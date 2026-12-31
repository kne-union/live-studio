// 后端 MCP 纯逻辑测试：node --test backend/mcp/mcp.test.ts（Node 22+ 原生类型剥离）
import test from 'node:test';
import assert from 'node:assert/strict';
import { packLiveZip, unpackLiveZip, encodeLiveStorage, decodeLiveStorage } from './zip.ts';
import { decodeLivePackageBytes, decodeLivePackageText, encodeLivePackage } from './package.ts';
import { validateLivePackage } from './validate.ts';
import { createTools } from './tools.ts';
import type { ActiveDocument, McpTool, ToolContext } from './tools.ts';
import { createMcpHttpHandler, createRpcHandler } from './server.ts';

const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const createMemoryContext = () => {
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>(['/data', '/home/user']);
  let active: ActiveDocument | null = null;
  const opened: string[] = [];

  const statPath = (path: string) => {
    if (files.has(path)) {
      return { isDirectory: false, isFile: true, size: files.get(path)!.length };
    }
    if (dirs.has(path)) return { isDirectory: true, isFile: false, size: 0 };
    throw new Error(`ENOENT: ${path}`);
  };

  const ctx: ToolContext = {
    fs: {
      readFile: async path => {
        const value = files.get(path);
        if (!value) throw new Error(`ENOENT: ${path}`);
        return value;
      },
      writeFile: async (path, bytes) => {
        files.set(path, bytes);
      },
      stat: async path => statPath(path),
      makeDir: async path => {
        dirs.add(path);
      },
      readDir: async path => {
        const entries = new Map<string, boolean>();
        for (const key of [...files.keys(), ...dirs]) {
          if (!key.startsWith(`${path}/`)) continue;
          const rest = key.slice(path.length + 1);
          const name = rest.split('/')[0];
          if (name) entries.set(name, dirs.has(`${path}/${name}`));
        }
        return [...entries].map(([name, isDirectory]) => ({ name, isDirectory }));
      }
    },
    getDataDir: async () => '/data',
    getHomeDir: () => '/home/user',
    getActiveDocument: () => active,
    openInStudio: path => {
      opened.push(path);
    },
    version: '0.2.0'
  };

  return { ctx, files, opened, setActive: (doc: ActiveDocument | null) => { active = doc; } };
};

const callTool = async (tools: McpTool[], name: string, args: Record<string, any>, ctx: ToolContext) => {
  const tool = tools.find(item => item.name === name);
  assert.ok(tool, `tool ${name} should exist`);
  const result = await tool!.handler(args, ctx);
  return typeof result === 'string' ? result : (result as Record<string, any>);
};

test('zip 与 LIVEPKG1 编解码可往返（含二进制资源）', async () => {
  const files = {
    'manifest.json': '{"specVersion":"1.0.0"}\n',
    'src/index.jsx': '<div>hello</div>\n',
    'src/assets/logo.png': PNG_DATA_URL
  };
  const bytes = packLiveZip(files);
  const unpacked = await unpackLiveZip(bytes);
  assert.equal(unpacked['src/index.jsx'], '<div>hello</div>\n');
  assert.equal(unpacked['src/assets/logo.png'], PNG_DATA_URL);

  const storage = encodeLiveStorage(files);
  assert.ok(storage.startsWith('LIVEPKG1:'));
  const decoded = await decodeLiveStorage(storage);
  assert.equal(decoded['src/index.jsx'], '<div>hello</div>\n');
  assert.equal(decoded['src/assets/logo.png'], PNG_DATA_URL);
});

test('包编解码往返：LIVEPKG1 文本与 ZIP 字节', async () => {
  const pkg = {
    manifest: {
      specVersion: '1.0.0',
      name: 'HelloCard',
      displayName: 'Hello Card',
      version: '1.0.0',
      description: '',
      remotes: [],
      entry: 'src/index.jsx',
      scope: {},
      libs: [],
      dependencies: {},
      components: {},
      styles: [],
      styleDependencies: [],
      props: { schema: { type: 'object', properties: {} }, defaults: {} }
    },
    files: {
      'src/index.jsx': '<Antd.Card>hi</Antd.Card>\n',
      'manifest.json': ''
    }
  };
  const storage = encodeLivePackage(pkg);
  const decoded = await decodeLivePackageText(storage);
  assert.equal(decoded.manifest.name, 'HelloCard');
  assert.equal(decoded.files['src/index.jsx'], '<Antd.Card>hi</Antd.Card>\n');

  const bytes = packLiveZip(decoded.files);
  const fromBytes = await decodeLivePackageBytes(bytes);
  assert.equal(fromBytes.manifest.entry, 'src/index.jsx');
});

test('校验器：合法包通过，非法清单与注入名冲突报错', () => {
  const valid = validateLivePackage({
    manifest: {
      specVersion: '1.0.0',
      name: 'HelloCard',
      version: '1.0.0',
      entry: 'src/index.jsx',
      components: {},
      styles: [],
      styleDependencies: [],
      props: { schema: { type: 'object', properties: {} }, defaults: {} }
    },
    files: { 'src/index.jsx': '<div />\n' }
  });
  assert.equal(valid.ok, true);

  const badName = validateLivePackage({
    manifest: { specVersion: '1.0.0', name: 'bad-name', version: '1.0.0', entry: 'src/index.jsx' },
    files: { 'src/index.jsx': '<div />\n' }
  });
  assert.equal(badName.ok, false);
  assert.ok(badName.errors.some(item => item.includes('name 必须匹配')));

  const conflict = validateLivePackage({
    manifest: {
      specVersion: '1.0.0',
      name: 'HelloCard',
      version: '1.0.0',
      entry: 'src/index.jsx',
      libs: [{ name: 'React' }]
    },
    files: { 'src/index.jsx': '<div />\n' }
  });
  assert.equal(conflict.ok, false);
  assert.ok(conflict.errors.some(item => item.includes('内置名冲突')));

  const badPath = validateLivePackage({
    manifest: { specVersion: '1.0.0', name: 'HelloCard', version: '1.0.0', entry: 'src/index.jsx' },
    files: { 'src/index.jsx': '<div />\n', '../evil.js': 'x' }
  });
  assert.equal(badPath.ok, false);
  assert.ok(badPath.errors.some(item => item.includes('非法文件路径')));
});

test('工具：create → read → update → validate → list → open', async () => {
  const tools = createTools();
  const { ctx, opened, setActive } = createMemoryContext();

  const created = await callTool(
    tools,
    'live_create_package',
    {
      path: '/tmp/hello-card',
      files: {
        'src/index.jsx': '<Antd.Card title={props.title}><Badge /></Antd.Card>\n',
        'src/Badge.jsx': '<Antd.Tag>{props.text}</Antd.Tag>\n',
        'styles/badge.css': '.badge { color: red; }\n'
      },
      manifest: {
        specVersion: '1.0.0',
        name: 'HelloCard',
        displayName: 'Hello Card',
        version: '1.0.0',
        remotes: [],
        entry: 'src/index.jsx',
        scope: {},
        libs: [],
        dependencies: {},
        components: {
          Badge: {
            entry: 'src/Badge.jsx',
            scope: {},
            libs: [],
            dependencies: {},
            components: {},
            styles: ['styles/badge.css'],
            styleDependencies: [],
            props: { schema: { type: 'object', properties: { text: { type: 'string', default: 'Live' } } }, defaults: { text: 'Live' } }
          }
        },
        styles: [],
        styleDependencies: [],
        props: {
          schema: { type: 'object', properties: { title: { type: 'string', default: 'Hello' } } },
          defaults: { title: 'Hello' }
        }
      },
      open_in_studio: true
    },
    ctx
  );
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(created.path, '/tmp/hello-card.live');
  assert.equal(created.written, true);
  assert.deepEqual(opened, ['/tmp/hello-card.live']);

  const read = await callTool(tools, 'live_read_package', { path: '/tmp/hello-card.live' }, ctx);
  assert.equal(read.validation.ok, true);
  assert.equal(read.manifest.name, 'HelloCard');
  assert.equal(read.files['src/index.jsx'], '<Antd.Card title={props.title}><Badge /></Antd.Card>\n');
  assert.equal(read.files['styles/badge.css'], '.badge { color: red; }\n');

  // 更新：新增资源、删除文件、合并 manifest
  const updated = await callTool(
    tools,
    'live_update_package',
    {
      path: '/tmp/hello-card.live',
      files: { 'src/assets/logo.png': PNG_DATA_URL, 'src/note.txt': 'hello' },
      remove_files: ['styles/badge.css'],
      manifest: { description: 'updated' }
    },
    ctx
  );
  assert.equal(updated.ok, false);
  assert.ok(updated.errors.some((item: string) => item.includes('缺少样式文件')));

  // 失败时不写盘：再读仍是旧内容
  const stillOld = await callTool(tools, 'live_read_package', { path: '/tmp/hello-card.live' }, ctx);
  assert.equal(stillOld.manifest.description, '');

  // 同时移除 Badge 的 styles 声明后再更新成功
  const updatedOk = await callTool(
    tools,
    'live_update_package',
    {
      path: '/tmp/hello-card.live',
      files: { 'src/assets/logo.png': PNG_DATA_URL, 'src/note.txt': 'hello' },
      remove_files: ['styles/badge.css'],
      manifest: {
        description: 'updated',
        components: {
          Badge: {
            entry: 'src/Badge.jsx',
            scope: {},
            libs: [],
            dependencies: {},
            components: {},
            styles: [],
            styleDependencies: [],
            props: { schema: { type: 'object', properties: { text: { type: 'string', default: 'Live' } } }, defaults: { text: 'Live' } }
          }
        }
      }
    },
    ctx
  );
  assert.equal(updatedOk.ok, true, JSON.stringify(updatedOk));
  assert.equal(updatedOk.manifest.description, 'updated');
  assert.ok(updatedOk.files.includes('src/assets/logo.png'));
  assert.ok(!updatedOk.files.includes('styles/badge.css'));

  const readAssets = await callTool(tools, 'live_read_package', { path: '/tmp/hello-card.live', include_assets: false }, ctx);
  assert.equal(readAssets.files['src/assets/logo.png'], undefined);
  assert.deepEqual(readAssets.binary_files, [{ path: 'src/assets/logo.png', mime: 'image/png' }]);

  const validated = await callTool(tools, 'live_validate_package', { path: '/tmp/hello-card.live' }, ctx);
  assert.equal(validated.ok, true);

  // 当前文档同步
  const latest = await callTool(tools, 'live_read_package', { path: '/tmp/hello-card.live' }, ctx);
  setActive({ name: 'hello-card.live', path: '/tmp/hello-card.live', content: encodeLivePackage({ manifest: latest.manifest, files: latest.files }) });
  const active = await callTool(tools, 'live_get_active_document', { include_assets: false }, ctx);
  assert.equal(active.open, true);
  assert.equal(active.manifest.name, 'HelloCard');
  assert.deepEqual(active.binary_files, [{ path: 'src/assets/logo.png', mime: 'image/png' }]);

  // 列表
  const listed = await callTool(tools, 'live_list_packages', { directory: '/tmp' }, ctx);
  assert.equal(listed.count, 1);
  assert.equal(listed.packages[0].name, 'hello-card.live');

  // 打开
  const openedRes = await callTool(tools, 'live_open_in_studio', { path: '/tmp/hello-card.live' }, ctx);
  assert.equal(openedRes.ok, true);
  assert.equal(opened.length, 2);

  // 指南
  const guide = await callTool(tools, 'live_get_guide', {}, ctx);
  assert.ok(typeof guide === 'string' && guide.includes('manifest.json'));
});

test('工具：自动生成 manifest 与校验失败不写盘', async () => {
  const tools = createTools();
  const { ctx } = createMemoryContext();

  const created = await callTool(
    tools,
    'live_create_package',
    {
      path: '/tmp/auto-card',
      files: { 'src/index.jsx': '<div>auto</div>\n' },
      display_name: 'Auto Card'
    },
    ctx
  );
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(created.manifest.name, 'AutoCard');
  assert.equal(created.manifest.displayName, 'Auto Card');
  assert.equal(created.manifest.entry, 'src/index.jsx');
  assert.equal(created.path, '/tmp/auto-card.live');

  const invalid = await callTool(
    tools,
    'live_create_package',
    { path: '/tmp/broken', files: { 'src/other.txt': 'no entry' } },
    ctx
  );
  assert.equal(invalid.ok, false);
  assert.equal(invalid.written, false);
  assert.ok(invalid.errors.length > 0);
  await assert.rejects(() => ctx.fs.readFile('/tmp/broken.live'));

  // 默认写入应用数据目录
  const defaultPath = await callTool(
    tools,
    'live_create_package',
    { files: { 'src/index.jsx': '<div />\n' }, name: 'DefaultCard' },
    ctx
  );
  assert.equal(defaultPath.ok, true, JSON.stringify(defaultPath));
  assert.equal(defaultPath.path, '/data/packages/DefaultCard.live');
});

test('MCP HTTP：鉴权、Origin 拦截、initialize/tools/list/tools/call 与通知', async () => {
  const tools = createTools();
  const { ctx } = createMemoryContext();
  const token = 'test-token-1234567890';
  const handler = createMcpHttpHandler({ token, version: '0.2.0', tools, context: ctx });
  const endpoint = 'http://127.0.0.1:4319/mcp';
  const authHeaders = { 'content-type': 'application/json', authorization: `Bearer ${token}` };

  const unauthorized = await handler(new Request(endpoint, { method: 'POST', body: '{}' }));
  assert.equal(unauthorized.status, 401);

  const originBlocked = await handler(
    new Request(endpoint, { method: 'POST', headers: { ...authHeaders, origin: 'https://evil.example' }, body: '{}' })
  );
  assert.equal(originBlocked.status, 403);

  // 本机来源（部分客户端如 txiki.js fetch 会自动带 Origin）放行
  const localOrigin = await handler(
    new Request(endpoint, { method: 'POST', headers: { ...authHeaders, origin: 'http://127.0.0.1' }, body: JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'ping' }) })
  );
  assert.equal(localOrigin.status, 200);

  const getNotAllowed = await handler(new Request(endpoint, { method: 'GET', headers: authHeaders }));
  assert.equal(getNotAllowed.status, 405);

  const initialize = await handler(
    new Request(endpoint, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } })
    })
  );
  assert.equal(initialize.status, 200);
  const initBody = await initialize.json();
  assert.equal(initBody.result.protocolVersion, '2025-06-18');
  assert.equal(initBody.result.serverInfo.name, 'live-studio');
  assert.equal(initBody.result.capabilities.tools.listChanged, false);

  const notification = await handler(
    new Request(endpoint, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    })
  );
  assert.equal(notification.status, 202);

  const list = await handler(
    new Request(endpoint, { method: 'POST', headers: authHeaders, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) })
  );
  const listBody = await list.json();
  const names = listBody.result.tools.map((item: { name: string }) => item.name);
  assert.ok(names.includes('live_create_package'));
  assert.ok(names.includes('live_update_package'));
  assert.ok(names.includes('live_get_guide'));

  const call = await handler(
    new Request(endpoint, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'live_create_package', arguments: { path: '/tmp/http-card', files: { 'src/index.jsx': '<div>http</div>\n' }, name: 'HttpCard' } }
      })
    })
  );
  const callBody = await call.json();
  assert.equal(callBody.result.isError, false);
  const parsed = JSON.parse(callBody.result.content[0].text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.path, '/tmp/http-card.live');

  const unknownTool = await handler(
    new Request(endpoint, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } })
    })
  );
  const unknownBody = await unknownTool.json();
  assert.equal(unknownBody.error.code, -32602);

  const unknownMethod = await createRpcHandler({ token, version: '0.2.0', tools, context: ctx })({
    jsonrpc: '2.0',
    id: 5,
    method: 'resources/list'
  });
  assert.equal((unknownMethod as any).error.code, -32601);

  // 批量请求
  const batch = await handler(
    new Request(endpoint, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 6, method: 'ping' },
        { jsonrpc: '2.0', method: 'notifications/initialized' }
      ])
    })
  );
  const batchBody = await batch.json();
  assert.equal(batchBody.length, 1);
  assert.equal(batchBody[0].id, 6);
  assert.deepEqual(batchBody[0].result, {});
});
