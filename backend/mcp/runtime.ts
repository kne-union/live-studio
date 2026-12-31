// Live Studio 本地 MCP 运行时：
// - 默认把 MCP 服务作为独立后台进程（node live-studio-mcp.mjs --http）运行并注册开机自启动，
//   这样关闭 Live Studio 窗口后 MCP 仍可用（WorkBuddy / Cursor 等 HTTP 客户端）；
// - 未检测到 Node.js 时回退到应用内 tjs.serve（仅在应用运行时可用）。
import { createMcpHttpHandler } from './server.ts';
import { createTools } from './tools.ts';
import type { ActiveDocument, ToolContext, ToolFs } from './tools.ts';

const MCP_HOST = '127.0.0.1';
const MCP_PREFERRED_PORT = 4319;
const MCP_PORT_RANGE = 20;
const MCP_CONFIG_FILE = 'mcp.json';
const MCP_BRIDGE_FILE = 'live-studio-mcp.mjs';
const ACTIVE_DOCUMENT_FILE = 'active-document.json';
const AUTOSTART_LABEL = 'io.live.studio.mcp';
const MAX_ACTIVE_DOCUMENT_LENGTH = 16 * 1024 * 1024;
const SERVICE_READY_TIMEOUT = 25000;

export interface McpInfo {
  running: boolean;
  enabled: boolean;
  url: string;
  token: string;
  port: number | null;
  bridgePath?: string;
  /** 由独立后台进程提供服务（应用关闭后仍可用） */
  standalone?: boolean;
  /** 已注册开机自启动 */
  autostart?: boolean;
  error?: string;
}

export interface McpHooks {
  openInStudio: (path: string) => void;
  version?: string;
}

type StoredConfig = { token: string; enabled: boolean };
type RawConfig = Record<string, unknown>;

let currentInfo: McpInfo = { running: false, enabled: true, url: '', token: '', port: null };
let activeDocument: ActiveDocument | null = null;
let server: ReturnType<typeof tjs.serve> | null = null;
let startPromise: Promise<McpInfo> | null = null;
let activeDocWriteChain: Promise<void> = Promise.resolve();

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const envOf = (): Record<string, string | undefined> => (tjs.env || {}) as Record<string, string | undefined>;

// 执行系统命令并等待退出（用于 macOS 通过 launchctl 托管后台服务）
const runCommand = async (args: string[], timeout = 5000): Promise<{ code: number; output: string }> => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const child = tjs.spawn(args, { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
    const finished = (async () => {
      const [status, out, err] = await Promise.all([
        child.wait(),
        child.stdout ? child.stdout.text() : Promise.resolve(''),
        child.stderr ? child.stderr.text() : Promise.resolve('')
      ]);
      return { code: status.exit_status, output: `${out}${err}`.trim() };
    })();
    const timedOut = new Promise<{ code: number; output: string }>(resolve => {
      timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // 进程已退出
        }
        resolve({ code: -1, output: 'timeout' });
      }, timeout);
    });
    return await Promise.race([finished, timedOut]);
  } catch (error) {
    return { code: -1, output: errorMessage(error) };
  } finally {
    if (timer) clearTimeout(timer);
  }
};

let cachedUid: string | null = null;
const currentUid = async (): Promise<string> => {
  if (cachedUid) return cachedUid;
  const envUid = envOf().UID || envOf().uid;
  if (envUid && /^\d+$/.test(envUid)) {
    cachedUid = envUid;
    return cachedUid;
  }
  const result = await runCommand(['/usr/bin/id', '-u'], 2000);
  const uid = result.code === 0 ? result.output.trim().split(/\s+/).pop() || '' : '';
  if (/^\d+$/.test(uid)) cachedUid = uid;
  return /^\d+$/.test(uid) ? uid : '';
};

// macOS：后台 MCP 服务交给 launchd（LaunchAgent）启动，而不是作为 Live Studio 的子进程 spawn。
// 否则应用退出后子进程仍在运行，macOS 会一直把应用当作“有子进程存活”而保留 Dock 栏图标。
const isLaunchAgentLoaded = async (): Promise<boolean> => {
  const uid = await currentUid();
  if (!uid) return false;
  const result = await runCommand(['/bin/launchctl', 'print', `gui/${uid}/${AUTOSTART_LABEL}`], 1500);
  return result.code === 0;
};

const launchAgentDarwin = async (
  plistPath: string,
  action: 'start' | 'stop',
  options: { reload?: boolean } = {}
): Promise<boolean> => {
  if (!plistPath) return false;
  const uid = await currentUid();
  if (!uid) return false;
  const domain = `gui/${uid}`;
  const service = `${domain}/${AUTOSTART_LABEL}`;
  if (action === 'stop') {
    const result = await runCommand(['/bin/launchctl', 'bootout', service]);
    return result.code === 0;
  }
  const loaded = await isLaunchAgentLoaded();
  // 任务已加载且 plist 未变化：直接重启进程即可，避免 bootout + bootstrap 触发 launchd 的重启节流延迟
  if (loaded && !options.reload) {
    const kickstart = await runCommand(['/bin/launchctl', 'kickstart', '-k', service]);
    if (kickstart.code === 0) return true;
  }
  if (loaded) {
    // 先卸载旧注册，确保 launchd 读取最新 plist 并重新启动
    await runCommand(['/bin/launchctl', 'bootout', service]);
    // 等旧任务真正卸载并释放端口，避免新进程启动时 4319 仍被占用而漂移到其他端口
    const unloadDeadline = Date.now() + 2500;
    while (Date.now() < unloadDeadline) {
      if (!(await isLaunchAgentLoaded())) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  const bootstrap = await runCommand(['/bin/launchctl', 'bootstrap', domain, plistPath]);
  if (bootstrap.code === 0) return true;
  const kickstart = await runCommand(['/bin/launchctl', 'kickstart', '-k', service]);
  if (kickstart.code !== 0) {
    console.error('[mcp] launchctl start failed:', bootstrap.output || kickstart.output);
  }
  return kickstart.code === 0;
};

const generateToken = (): string => {
  const bytes = new Uint8Array(24);
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (input: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
};

const getPaths = async (app: TinyApp): Promise<{ dataDir: string; resourcesDir: string; home: string }> => {
  try {
    const paths = await app.paths();
    return {
      dataDir: paths?.data || '',
      resourcesDir: paths?.resources || '',
      home: paths?.home || tjs.homeDir || envOf().HOME || envOf().USERPROFILE || ''
    };
  } catch {
    return { dataDir: '', resourcesDir: '', home: tjs.homeDir || envOf().HOME || envOf().USERPROFILE || '' };
  }
};

const detectPlatform = (dataDir: string): 'darwin' | 'win32' | 'linux' => {
  const env = envOf();
  if (env.OS === 'Windows_NT' || dataDir.includes('AppData') || dataDir.includes('\\')) return 'win32';
  if (dataDir.includes('Library/Application Support')) return 'darwin';
  return 'linux';
};

const readConfigJson = async (app: TinyApp): Promise<RawConfig> => {
  try {
    const { dataDir } = await getPaths(app);
    if (!dataDir) return {};
    const raw = await tjs.readFile(`${dataDir}/${MCP_CONFIG_FILE}`);
    const parsed = JSON.parse(new TextDecoder().decode(raw));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as RawConfig) : {};
  } catch {
    return {};
  }
};

const readStoredConfig = async (app: TinyApp): Promise<StoredConfig> => {
  const parsed = await readConfigJson(app);
  return {
    token: typeof parsed.token === 'string' && parsed.token.length >= 16 ? parsed.token : generateToken(),
    enabled: parsed.enabled !== false
  };
};

const writeConfig = async (app: TinyApp, info: McpInfo, extra?: RawConfig): Promise<void> => {
  try {
    const { dataDir } = await getPaths(app);
    if (!dataDir) return;
    await tjs.makeDir(dataDir, { recursive: true });
    const existing = await readConfigJson(app);
    await tjs.writeFile(
      `${dataDir}/${MCP_CONFIG_FILE}`,
      JSON.stringify(
        {
          ...existing,
          token: info.token,
          enabled: info.enabled,
          port: info.port,
          url: info.url,
          bridgePath: info.bridgePath,
          updatedAt: Date.now(),
          ...extra
        },
        null,
        2
      )
    );
  } catch (error) {
    console.error('[mcp] write config file failed:', errorMessage(error));
  }
};

// 把随应用打包的 stdio 桥接/独立服务脚本复制到应用数据目录，安装后的用户也能拿到稳定、可读的脚本路径
const ensureBridgePath = async (app: TinyApp): Promise<string> => {
  const { resourcesDir, dataDir } = await getPaths(app);
  if (dataDir) {
    const target = `${dataDir}/${MCP_BRIDGE_FILE}`;
    if (resourcesDir) {
      try {
        const source = await tjs.readFile(`${resourcesDir}/${MCP_BRIDGE_FILE}`);
        await tjs.makeDir(dataDir, { recursive: true });
        await tjs.writeFile(target, source);
        return target;
      } catch {
        // 读取打包资源失败时尝试复用已复制的文件
      }
    }
    try {
      await tjs.stat(target);
      return target;
    } catch {
      // 尚未复制过
    }
  }
  return resourcesDir ? `${resourcesDir}/${MCP_BRIDGE_FILE}` : '';
};

const compareNodeVersions = (a: string, b: string): number => {
  const parse = (value: string) => value.replace(/^v/i, '').split(/[^0-9]+/).filter(Boolean).map(Number);
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return diff;
  }
  return 0;
};

// 从 Finder / Dock 启动的安装版应用 PATH 很精简（通常只有 /usr/bin:/bin:/usr/sbin:/sbin），
// 因此除 PATH 外还需扫描 Homebrew、nvm、fnm、volta、官方安装包等常见 Node.js 安装位置
export const findNodePath = async (): Promise<string> => {
  const env = envOf();
  const isWindows = env.OS === 'Windows_NT';
  const home = env.HOME || env.USERPROFILE || tjs.homeDir || '';
  const pathValue = env.PATH || env.Path || '';
  const dirs: string[] = pathValue.split(isWindows ? ';' : ':').filter(Boolean);
  const addDir = (dir?: string) => {
    if (dir) dirs.push(dir);
  };
  if (isWindows) {
    const appData = env.APPDATA || (home ? `${home}/AppData/Roaming` : '');
    const localAppData = env.LOCALAPPDATA || (home ? `${home}/AppData/Local` : '');
    addDir(`${env.ProgramFiles || 'C:/Program Files'}/nodejs`);
    addDir(`${env['ProgramFiles(x86)'] || 'C:/Program Files (x86)'}/nodejs`);
    addDir(localAppData ? `${localAppData}/Programs/nodejs` : '');
    addDir(`${appData}/nvm/current`);
    addDir(env.NVM_SYMLINK);
    addDir(home ? `${home}/.volta/bin` : '');
    addDir(home ? `${home}/scoop/shims` : '');
  } else {
    addDir('/opt/homebrew/bin');
    addDir('/usr/local/bin');
    addDir('/opt/local/bin');
    addDir('/usr/bin');
    if (home) {
      addDir(`${home}/.volta/bin`);
      addDir(`${home}/.local/bin`);
      addDir(`${home}/.asdf/shims`);
      addDir(`${home}/.fnm/current/bin`);
      addDir(`${home}/.local/share/fnm/aliases/default/bin`);
      // nvm 目录下按版本号取最新安装的 Node.js
      const nvmDir = env.NVM_DIR || `${home}/.nvm`;
      try {
        const handle = await tjs.readDir(`${nvmDir}/versions/node`);
        const versions: string[] = [];
        try {
          for await (const entry of handle) {
            if (entry.isDirectory && /^v\d+/i.test(entry.name)) versions.push(entry.name);
          }
        } finally {
          try {
            await handle.close();
          } catch {
            // 目录句柄已关闭时忽略
          }
        }
        versions.sort((a, b) => compareNodeVersions(b, a));
        if (versions[0]) addDir(`${nvmDir}/versions/node/${versions[0]}/bin`);
      } catch {
        // 未安装 nvm
      }
    }
  }
  const names = isWindows ? ['node.exe', 'node.cmd'] : ['node'];
  const seen = new Set<string>();
  for (const dir of dirs) {
    const normalized = dir.replace(/[\\/]+$/, '');
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    for (const name of names) {
      const candidate = `${normalized}/${name}`;
      try {
        const stat = await tjs.stat(candidate);
        if (stat.isFile) return candidate;
      } catch {
        // 继续查找
      }
    }
  }
  return '';
};

const probeEndpoint = async (url: string, token: string, timeout = 1000): Promise<boolean> => {
  if (!url) return false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<boolean>(resolve => {
    timer = setTimeout(() => resolve(false), timeout);
  });
  const request = (async (): Promise<boolean> => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'probe', method: 'initialize', params: {} })
      });
      if (!response.ok) return false;
      const payload = (await response.json()) as { result?: unknown };
      return Boolean(payload && payload.result);
    } catch {
      return false;
    }
  })();
  try {
    return await Promise.race([request, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const waitForEndpoint = async (app: TinyApp, timeout: number): Promise<{ url: string; port: number | null; token: string } | null> => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const config = await readConfigJson(app);
    const url = typeof config.url === 'string' ? config.url : '';
    const token = typeof config.token === 'string' ? config.token : '';
    if (url && config.enabled !== false && (await probeEndpoint(url, token, 400))) {
      return { url, port: typeof config.port === 'number' ? config.port : null, token };
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  return null;
};

const xmlEscape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const autostartFile = async (app: TinyApp): Promise<string> => {
  const { dataDir, home } = await getPaths(app);
  if (!home) return '';
  const platform = detectPlatform(dataDir);
  if (platform === 'darwin') return `${home}/Library/LaunchAgents/${AUTOSTART_LABEL}.plist`;
  if (platform === 'win32') {
    const appData = (envOf().APPDATA || `${home}/AppData/Roaming`).replace(/\\/g, '/');
    return `${appData}/Microsoft/Windows/Start Menu/Programs/Startup/${AUTOSTART_LABEL}.vbs`;
  }
  const configHome = (envOf().XDG_CONFIG_HOME || `${home}/.config`).replace(/\/+$/, '');
  return `${configHome}/autostart/${AUTOSTART_LABEL}.desktop`;
};

const checkAutostart = async (app: TinyApp): Promise<boolean> => {
  const file = await autostartFile(app);
  if (!file) return false;
  try {
    await tjs.stat(file);
    return true;
  } catch {
    return false;
  }
};

const writeAutostart = async (
  app: TinyApp,
  nodePath: string,
  bridgePath: string
): Promise<{ autostart: boolean; changed: boolean }> => {
  const { dataDir, home } = await getPaths(app);
  const file = await autostartFile(app);
  if (!file || !home) return { autostart: false, changed: false };
  const platform = detectPlatform(dataDir);
  const readPrevious = async (): Promise<string> => {
    try {
      return new TextDecoder().decode(await tjs.readFile(file));
    } catch {
      return '';
    }
  };
  try {
    if (platform === 'darwin') {
      await tjs.makeDir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
      const logFile = `${dataDir}/mcp-server.log`;
      const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${AUTOSTART_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodePath)}</string>
    <string>${xmlEscape(bridgePath)}</string>
    <string>--http</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>1</integer>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xmlEscape(logFile)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(logFile)}</string>
</dict>
</plist>
`;
      const changed = (await readPrevious()) !== plist;
      if (changed) await tjs.writeFile(file, plist);
      return { autostart: true, changed };
    }
    if (platform === 'win32') {
      await tjs.makeDir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
      const vbs = `Set sh = CreateObject("WScript.Shell")\r\nsh.Run """${nodePath}"" ""${bridgePath}"" --http", 0, False\r\n`;
      await tjs.writeFile(file, vbs);
      return { autostart: true, changed: true };
    }
    await tjs.makeDir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
    const desktop = `[Desktop Entry]
Type=Application
Name=Live Studio MCP
Comment=Live Studio local MCP server
Exec="${nodePath}" "${bridgePath}" --http
Terminal=false
X-GNOME-Autostart-enabled=true
`;
    await tjs.writeFile(file, desktop);
    return { autostart: true, changed: true };
  } catch (error) {
    console.error('[mcp] write autostart failed:', errorMessage(error));
    return { autostart: false, changed: false };
  }
};

const removeAutostart = async (app: TinyApp): Promise<void> => {
  const file = await autostartFile(app);
  if (!file) return;
  const { dataDir } = await getPaths(app);
  if (detectPlatform(dataDir) === 'darwin') {
    // 先让 launchd 停止并卸载任务，避免关闭开关后后台服务仍驻留
    await launchAgentDarwin(file, 'stop');
  }
  try {
    await tjs.remove(file);
  } catch {
    // 文件不存在时忽略
  }
};

const spawnStandalone = async (app: TinyApp, nodePath: string, bridgePath: string): Promise<void> => {
  const args = [nodePath, bridgePath, '--http'];
  const spawnHidden = (app as unknown as { spawnHidden?: (cmd: string[], opts?: unknown) => unknown }).spawnHidden;
  if (typeof spawnHidden === 'function') {
    try {
      spawnHidden.call(app, args, { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
      return;
    } catch (error) {
      console.error('[mcp] spawnHidden failed, falling back to tjs.spawn:', errorMessage(error));
    }
  }
  try {
    tjs.spawn(args, { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
  } catch (error) {
    console.error('[mcp] spawn standalone server failed:', errorMessage(error));
  }
};

// 启动独立后台服务并注册开机自启动；没有 Node.js 时返回 null（由调用方回退应用内服务）
const startStandalone = async (app: TinyApp, token: string): Promise<McpInfo | null> => {
  const bridgePath = await ensureBridgePath(app);
  if (!bridgePath) return null;
  const nodePath = await findNodePath();
  if (!nodePath) {
    console.error('[mcp] Node.js not found; falling back to in-app server (MCP will stop when the app quits)');
    return null;
  }

  const { autostart, changed: autostartChanged } = await writeAutostart(app, nodePath, bridgePath);

  // 已有实例在运行（例如上次启动的独立服务）时直接复用
  const existing = await readConfigJson(app);
  const existingUrl = typeof existing.url === 'string' ? existing.url : '';
  if (existingUrl && existing.enabled !== false && (await probeEndpoint(existingUrl, typeof existing.token === 'string' ? existing.token : token, 500))) {
    const info: McpInfo = {
      running: true,
      enabled: true,
      url: existingUrl,
      token: typeof existing.token === 'string' && existing.token ? existing.token : token,
      port: typeof existing.port === 'number' ? existing.port : null,
      bridgePath,
      standalone: true,
      autostart
    };
    currentInfo = info;
    return { ...info };
  }

  // 清理上次遗留的端点信息：避免等待新服务时探测到即将退出的旧进程，导致记录到错误端口
  await writeConfig(
    app,
    { running: false, enabled: true, url: '', token, port: null, bridgePath },
    { pid: null }
  );

  const { dataDir } = await getPaths(app);
  const platform = detectPlatform(dataDir);
  let launched = false;
  if (platform === 'darwin') {
    const plist = await autostartFile(app);
    launched = plist ? await launchAgentDarwin(plist, 'start', { reload: autostartChanged }) : false;
    if (!launched) {
      console.error('[mcp] launchd start unavailable, falling back to child process');
    }
  }
  if (!launched) {
    await spawnStandalone(app, nodePath, bridgePath);
  }
  let ready: { url: string; port: number | null; token: string } | null = null;
  if (platform === 'darwin' && launched) {
    ready = await waitForEndpoint(app, 1500);
    if (!ready && (await isLaunchAgentLoaded())) {
      // launchd 对刚卸载 / 重新加载的任务有启动节流延迟：主动 kickstart 立即拉起后台服务
      const uid = await currentUid();
      if (uid) await runCommand(['/bin/launchctl', 'kickstart', '-k', `gui/${uid}/${AUTOSTART_LABEL}`]);
      ready = await waitForEndpoint(app, SERVICE_READY_TIMEOUT);
    }
  } else {
    ready = await waitForEndpoint(app, SERVICE_READY_TIMEOUT);
  }
  if (!ready) {
    // launchd 任务仍在启动中（例如首次加载较慢）：不要回退应用内服务抢占 4319，避免与后台服务端口错位
    if (platform === 'darwin' && (launched || (await isLaunchAgentLoaded()))) {
      currentInfo = {
        running: false,
        enabled: true,
        url: '',
        token,
        port: null,
        bridgePath,
        standalone: true,
        autostart,
        error: 'MCP background service is starting'
      };
      return { ...currentInfo };
    }
    return null;
  }

  const info: McpInfo = {
    running: true,
    enabled: true,
    url: ready.url,
    token: ready.token || token,
    port: ready.port,
    bridgePath,
    standalone: true,
    autostart
  };
  currentInfo = info;
  await writeConfig(app, info);
  console.log(`[mcp] standalone MCP server ready on ${info.url}`);
  return { ...info };
};

const createToolContext = (app: TinyApp, hooks: McpHooks): ToolContext => {
  const fs: ToolFs = {
    readFile: async path => tjs.readFile(path),
    writeFile: async (path, bytes) => tjs.writeFile(path, bytes),
    stat: async path => {
      const result = await tjs.stat(path);
      return { isDirectory: result.isDirectory, isFile: result.isFile, size: result.size };
    },
    makeDir: async (path, recursive) => tjs.makeDir(path, { recursive }),
    readDir: async path => {
      const handle = await tjs.readDir(path);
      const entries: Array<{ name: string; isDirectory: boolean }> = [];
      try {
        for await (const entry of handle) {
          entries.push({ name: entry.name, isDirectory: entry.isDirectory });
        }
      } finally {
        try {
          await handle.close();
        } catch {
          // 目录句柄已关闭时忽略
        }
      }
      return entries;
    }
  };

  return {
    fs,
    getDataDir: async () => {
      const paths = await app.paths();
      return paths?.data || '';
    },
    getHomeDir: () => tjs.homeDir || envOf().HOME || envOf().USERPROFILE || '',
    getActiveDocument: () => activeDocument,
    openInStudio: path => hooks.openInStudio(path),
    version: hooks.version || '0.0.0'
  };
};

// tjs.serve 在端口被占用时不会抛错（仍返回配置端口但实际未监听），因此先用 tjs.listen 探测
const isPortFree = async (port: number): Promise<boolean> => {
  try {
    const listener = await tjs.listen('tcp', MCP_HOST, port);
    await listener.close();
    return true;
  } catch {
    return false;
  }
};

const doStart = async (app: TinyApp, hooks: McpHooks): Promise<McpInfo> => {
  if (server && currentInfo.running) return { ...currentInfo };
  const { token } = await readStoredConfig(app);
  const handler = createMcpHttpHandler({
    token,
    version: hooks.version || '0.0.0',
    tools: createTools(),
    context: createToolContext(app, hooks)
  });

  let port = 0;
  for (let i = 0; i < MCP_PORT_RANGE; i += 1) {
    const candidate = MCP_PREFERRED_PORT + i;
    if (await isPortFree(candidate)) {
      port = candidate;
      break;
    }
  }

  let created: ReturnType<typeof tjs.serve> | null = null;
  let lastError: unknown = null;
  try {
    created = tjs.serve({ listenIp: MCP_HOST, port, fetch: handler });
  } catch (error) {
    lastError = error;
  }
  if (!created) {
    currentInfo = {
      running: false,
      enabled: true,
      url: '',
      token,
      port: null,
      bridgePath: currentInfo.bridgePath,
      error: errorMessage(lastError)
    };
    console.error('[mcp] failed to start local MCP server:', currentInfo.error);
    await writeConfig(app, currentInfo);
    return { ...currentInfo };
  }

  server = created;
  const boundPort = created.port;
  const bridgePath = await ensureBridgePath(app);
  currentInfo = {
    running: true,
    enabled: true,
    url: `http://${MCP_HOST}:${boundPort}/mcp`,
    token,
    port: boundPort,
    bridgePath: bridgePath || undefined,
    standalone: false,
    autostart: false
  };
  console.log(`[mcp] local MCP server listening on ${currentInfo.url} (in-app)`);
  await writeConfig(app, currentInfo, { pid: tjs.pid });
  return { ...currentInfo };
};

export const startMcp = async (app: TinyApp, hooks: McpHooks): Promise<McpInfo> => {
  if (startPromise) return startPromise;
  startPromise = doStart(app, hooks);
  try {
    return await startPromise;
  } finally {
    startPromise = null;
  }
};

export const stopMcp = async (app: TinyApp): Promise<McpInfo> => {
  const config = await readStoredConfig(app);
  const raw = await readConfigJson(app);
  const activeServer = server;
  server = null;
  if (activeServer) {
    try {
      await activeServer.close();
    } catch (error) {
      console.error('[mcp] close server failed:', errorMessage(error));
    }
  }
  const base: McpInfo = {
    running: false,
    enabled: false,
    url: '',
    token: currentInfo.token || config.token,
    port: null,
    bridgePath: currentInfo.bridgePath,
    standalone: false,
    autostart: false
  };
  // 写 enabled=false 让独立服务自行退出，并移除开机自启动项
  await writeConfig(app, base, { enabled: false, pid: null });
  await removeAutostart(app);

  const rawUrl = typeof raw.url === 'string' ? raw.url : '';
  const rawToken = typeof raw.token === 'string' ? raw.token : '';
  const rawPid = typeof raw.pid === 'number' ? raw.pid : 0;
  if (rawUrl) {
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      if (!(await probeEndpoint(rawUrl, rawToken, 300))) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (rawPid && rawPid !== tjs.pid && (await probeEndpoint(rawUrl, rawToken, 300))) {
      try {
        tjs.kill(rawPid, 'SIGTERM');
      } catch {
        // 进程已退出
      }
    }
  }
  currentInfo = { ...base };
  console.log('[mcp] local MCP server stopped');
  return { ...currentInfo };
};

export const setMcpEnabled = async (enabled: boolean, app: TinyApp, hooks: McpHooks): Promise<McpInfo> => {
  if (!enabled) return stopMcp(app);
  const config = await readStoredConfig(app);
  await writeConfig(
    app,
    {
      running: false,
      enabled: true,
      url: '',
      token: currentInfo.token || config.token,
      port: null,
      bridgePath: currentInfo.bridgePath
    },
    { enabled: true }
  );
  return initMcp(app, hooks);
};

// 应用启动时调用：按持久化的开关状态决定是否启动（优先独立后台服务 + 开机自启动）
export const initMcp = async (app: TinyApp, hooks: McpHooks): Promise<McpInfo> => {
  const config = await readStoredConfig(app);
  const bridgePath = await ensureBridgePath(app);
  if (!config.enabled) {
    currentInfo = {
      running: false,
      enabled: false,
      url: '',
      token: config.token,
      port: null,
      bridgePath: bridgePath || undefined,
      standalone: false,
      autostart: await checkAutostart(app)
    };
    return { ...currentInfo };
  }

  // 已有独立服务在运行（例如上次登录自启动的进程）时直接复用
  const existing = await readConfigJson(app);
  const existingUrl = typeof existing.url === 'string' ? existing.url : '';
  if (existingUrl && existing.enabled !== false && (await probeEndpoint(existingUrl, typeof existing.token === 'string' ? existing.token : config.token, 500))) {
    // 复用已运行的独立服务时不再重启它，但确保开机自启动文件存在（例如被手动删除后）
    let autostart = await checkAutostart(app);
    if (!autostart && bridgePath) {
      const nodePath = await findNodePath();
      if (nodePath) autostart = (await writeAutostart(app, nodePath, bridgePath)).autostart;
    }
    currentInfo = {
      running: true,
      enabled: true,
      url: existingUrl,
      token: typeof existing.token === 'string' && existing.token ? existing.token : config.token,
      port: typeof existing.port === 'number' ? existing.port : null,
      bridgePath: bridgePath || undefined,
      standalone: true,
      autostart
    };
    return { ...currentInfo };
  }

  const standalone = await startStandalone(app, config.token);
  if (standalone) return standalone;

  // 未检测到 Node.js：回退应用内服务（仅应用运行时可用）
  return startMcp(app, hooks);
};

export const getMcpInfo = (): McpInfo => ({ ...currentInfo });

// 后台服务可能在应用启动后才就绪（例如 launchd 延迟拉起）：查询状态时顺带探测一次并更新
export const refreshMcpInfo = async (app: TinyApp): Promise<McpInfo> => {
  if (currentInfo.running && currentInfo.url) return { ...currentInfo };
  const config = await readConfigJson(app);
  const url = typeof config.url === 'string' ? config.url : '';
  if (!url || config.enabled === false) return { ...currentInfo };
  const token = typeof config.token === 'string' && config.token ? config.token : currentInfo.token;
  if (!(await probeEndpoint(url, token, 500))) return { ...currentInfo };
  currentInfo = {
    ...currentInfo,
    running: true,
    enabled: true,
    url,
    token,
    port: typeof config.port === 'number' ? config.port : null,
    standalone: true,
    error: undefined
  };
  return { ...currentInfo };
};

const persistActiveDocument = (app: TinyApp | undefined, doc: ActiveDocument | null): void => {
  if (!app) return;
  activeDocWriteChain = activeDocWriteChain
    .then(async () => {
      const { dataDir } = await getPaths(app);
      if (!dataDir) return;
      const payload = doc && doc.content
        ? { pid: tjs.pid, name: doc.name, path: doc.path, content: doc.content, updatedAt: Date.now() }
        : null;
      await tjs.writeFile(`${dataDir}/${ACTIVE_DOCUMENT_FILE}`, JSON.stringify(payload));
    })
    .catch(error => {
      console.error('[mcp] write active document failed:', errorMessage(error));
    });
};

export const clearActiveDocumentFile = async (app: TinyApp): Promise<void> => {
  try {
    const { dataDir } = await getPaths(app);
    if (!dataDir) return;
    await tjs.writeFile(`${dataDir}/${ACTIVE_DOCUMENT_FILE}`, 'null');
  } catch {
    // 忽略清理失败
  }
};

export const setActiveDocument = (doc: unknown, app?: TinyApp): boolean => {
  if (doc === null || doc === undefined) {
    activeDocument = null;
    persistActiveDocument(app, null);
    return true;
  }
  if (typeof doc !== 'object') return false;
  const input = doc as Record<string, unknown>;
  const content = typeof input.content === 'string' ? input.content : '';
  if (content.length > MAX_ACTIVE_DOCUMENT_LENGTH) {
    return false;
  }
  activeDocument = {
    name: typeof input.name === 'string' ? input.name : '未命名.live',
    path: typeof input.path === 'string' && input.path ? input.path : null,
    content
  };
  persistActiveDocument(app, activeDocument);
  return true;
};

export const getActiveDocument = (): ActiveDocument | null => activeDocument;
