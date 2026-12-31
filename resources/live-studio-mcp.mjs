#!/usr/bin/env node
// Live Studio 本地 MCP 的 stdio 桥接：把 stdin 的 JSON-RPC 行转发到 Live Studio 内置的本地 HTTP MCP 端点
// 适用于只支持 stdio 的 AI Agent 客户端（如 Claude Desktop）。
// 用法：LIVE_STUDIO_MCP_URL=http://127.0.0.1:4319/mcp LIVE_STUDIO_MCP_TOKEN=<token> node resources/live-studio-mcp.mjs
// 或：node resources/live-studio-mcp.mjs --url <url> --token <token>
import process from 'node:process';
import readline from 'node:readline';

const args = process.argv.slice(2);
const readArg = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(
    'Live Studio MCP stdio bridge\n\n' +
      'env:\n' +
      '  LIVE_STUDIO_MCP_URL    MCP endpoint (default: http://127.0.0.1:4319/mcp)\n' +
      '  LIVE_STUDIO_MCP_TOKEN  Bearer token shown in Live Studio Settings -> MCP\n\n' +
      'args:\n' +
      '  --url <url>     override endpoint\n' +
      '  --token <token> override token\n'
  );
  process.exit(0);
}

const url = readArg('--url') || process.env.LIVE_STUDIO_MCP_URL || 'http://127.0.0.1:4319/mcp';
const token = readArg('--token') || process.env.LIVE_STUDIO_MCP_TOKEN || '';

const writeMessage = message => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};

const forward = async text => {
  let id;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) id = parsed.id;
  } catch {
    // 交给服务端返回解析错误
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: text
    });
    const body = await response.text();
    if (body) {
      process.stdout.write(body.endsWith('\n') ? body : `${body}\n`);
      return;
    }
    if (!response.ok) {
      process.stderr.write(`[live-studio-mcp] HTTP ${response.status}\n`);
    }
  } catch (error) {
    const message = error?.cause?.message || error?.message || String(error);
    process.stderr.write(`[live-studio-mcp] request failed: ${message}\n`);
    if (id !== undefined && id !== null) {
      writeMessage({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: `Live Studio MCP 请求失败: ${message}` }
      });
    }
  }
};

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();

rl.on('line', line => {
  const text = line.trim();
  if (!text) return;
  chain = chain.then(() => forward(text));
});

rl.on('close', () => {
  chain.finally(() => process.exit(0));
});
