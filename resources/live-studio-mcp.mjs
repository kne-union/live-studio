#!/usr/bin/env node

// backend/mcp/standalone.ts
import process from "node:process";
import readline from "node:readline";
import http from "node:http";
import path from "node:path";
import { promises as fsPromises } from "node:fs";
import { homedir } from "node:os";
import { spawn } from "node:child_process";

// backend/mcp/server.ts
var SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
var JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};
var jsonResponse = (payload, status = 200) => new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });
var errorMessage = (error) => error instanceof Error ? error.message : String(error);
var isRecord = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
var rpcError = (id, code, message, data) => ({
  jsonrpc: "2.0",
  id: id === void 0 ? null : id,
  error: { code, message, ...data === void 0 ? {} : { data } }
});
var rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });
var createRpcHandler = (options) => {
  const { tools: tools2, context, version } = options;
  const serverName = options.serverName || "live-studio";
  const callTool = async (id, params) => {
    const name = isRecord(params) ? params.name : void 0;
    const tool = tools2.find((item) => item.name === name);
    if (!tool) {
      return rpcError(id, -32602, `Unknown tool: ${String(name)}`);
    }
    const args = isRecord(params) && isRecord(params.arguments) ? params.arguments : {};
    try {
      const result = await tool.handler(args, context);
      const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
      return rpcResult(id, { content: [{ type: "text", text }], isError: false });
    } catch (error) {
      return rpcResult(id, { content: [{ type: "text", text: errorMessage(error) }], isError: true });
    }
  };
  return async (message) => {
    if (!isRecord(message)) {
      return rpcError(null, -32600, "Invalid Request");
    }
    const hasId = Object.prototype.hasOwnProperty.call(message, "id");
    const id = message.id;
    if (message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      return hasId ? rpcError(id, -32600, "Invalid Request") : null;
    }
    const method = message.method;
    const params = message.params;
    if (!hasId) {
      return null;
    }
    switch (method) {
      case "initialize": {
        const requested = isRecord(params) && typeof params.protocolVersion === "string" ? params.protocolVersion : "";
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
        return rpcResult(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: serverName, title: "Live Studio", version },
          instructions: "Live Studio \u672C\u5730 MCP \u670D\u52A1\uFF1A\u53EF\u8BFB\u53D6\u3001\u521B\u5EFA\u3001\u6821\u9A8C\u4E0E\u66F4\u65B0 .live \u7EC4\u4EF6\u5305\uFF0C\u5E76\u5728 Live Studio \u7A97\u53E3\u4E2D\u6253\u5F00\u6216\u8BFB\u53D6\u5F53\u524D\u6587\u6863\u3002\u751F\u6210\u6216\u7F16\u8F91\u7EC4\u4EF6\u524D\u5148\u8C03\u7528 live_get_guide \u4E86\u89E3\u5305\u683C\u5F0F\u3002"
        });
      }
      case "ping":
        return rpcResult(id, {});
      case "tools/list":
        return rpcResult(id, {
          tools: tools2.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema
          }))
        });
      case "tools/call":
        return callTool(id, params);
      default:
        return rpcError(id, -32601, `Method not found: ${method}`);
    }
  };
};
var isAuthorized = (header, token) => {
  if (!token || !header) return false;
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return header.slice(prefix.length).trim() === token;
};
var isAllowedOrigin = (origin) => {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "[::1]";
  } catch {
    return false;
  }
};
var createMcpHttpHandler = (options) => {
  const handleRpc = createRpcHandler(options);
  return async (request) => {
    let url;
    try {
      url = new URL(request.url, "http://127.0.0.1");
    } catch {
      return jsonResponse({ error: "bad request" }, 400);
    }
    if (url.pathname !== "/mcp") {
      return jsonResponse({ error: "not found", hint: "MCP endpoint is POST /mcp" }, 404);
    }
    if (!isAllowedOrigin(request.headers.get("origin"))) {
      return jsonResponse({ error: "origin not allowed" }, 403);
    }
    if (!isAuthorized(request.headers.get("authorization"), options.token)) {
      return jsonResponse({ error: "unauthorized", hint: "Authorization: Bearer <token>" }, 401);
    }
    if (request.method !== "POST") {
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    }
    let payload;
    try {
      payload = JSON.parse(await request.text());
    } catch {
      return jsonResponse(rpcError(null, -32700, "Parse error"), 400);
    }
    if (Array.isArray(payload)) {
      const responses = [];
      for (const item of payload) {
        responses.push(await handleRpc(item));
      }
      const filtered = responses.filter(Boolean);
      if (!filtered.length) {
        return new Response(null, { status: 202 });
      }
      return jsonResponse(filtered);
    }
    const response = await handleRpc(payload);
    if (!response) {
      return new Response(null, { status: 202 });
    }
    return jsonResponse(response);
  };
};

// backend/mcp/guide.ts
var LIVE_GUIDE = `# Live Component\uFF08\`.live\` \u5305\uFF09\u7F16\u5199\u6307\u5357

Live Component \u662F\u81EA\u5305\u542B\u7684 React \u7EC4\u4EF6\u5305\uFF1A\u4E00\u4E2A ZIP \u6587\u4EF6\uFF08\u6269\u5C55\u540D \`.live\`\uFF09\uFF0C\u6839\u76EE\u5F55\u542B \`manifest.json\`\uFF0C\u914D\u5408\u5206\u5C42 JSX \u6E90\u7801\u3001SCSS/CSS \u6837\u5F0F\u4E0E\u9759\u6001\u8D44\u6E90\u3002Live Studio \u7528 SWC \u5728\u6D4F\u89C8\u5668\u5185\u5373\u65F6\u7F16\u8BD1 JSX\uFF0C\u7528 Sass \u7F16\u8BD1\u6837\u5F0F\u3002

## \u63A8\u8350\u5DE5\u4F5C\u6D41

1. \u5148\u7528 \`live_read_package\` \u67E5\u770B\u73B0\u6709\u5305\uFF08\u5982\u679C\u662F\u7F16\u8F91\u4EFB\u52A1\uFF09\u3002
2. \u7528 \`live_create_package\` \u521B\u5EFA\u65B0\u5305\uFF0C\u6216\u7528 \`live_update_package\` \u4FEE\u6539\u5DF2\u6709\u5305\uFF08\u53EA\u4F20\u9700\u8981\u53D8\u66F4\u7684\u6587\u4EF6\uFF09\u3002
3. \u5DE5\u5177\u4F1A\u5148\u6821\u9A8C\u518D\u5199\u76D8\uFF1B\u82E5\u8FD4\u56DE validation.errors\uFF0C\u6309\u9519\u8BEF\u4FE1\u606F\u4FEE\u6B63\u540E\u91CD\u8BD5\uFF0C\u76F4\u5230 ok=true\u3002
4. \u5B8C\u6210\u540E\u53EF\u8C03\u7528 \`live_open_in_studio\` \u8BA9 Live Studio \u7A97\u53E3\u6253\u5F00\u8BE5\u6587\u4EF6\u67E5\u770B\u6548\u679C\u3002

## \u5305\u5185\u6587\u4EF6\u4E0E\u7F16\u7801

- \u6587\u4EF6\u952E\u4E3A\u76F8\u5BF9\u5305\u6839\u8DEF\u5F84\uFF0CMUST \u7528 \`/\` \u5206\u9694\uFF0CMUST NOT \u4EE5 \`/\` \u5F00\u5934\u3001MUST NOT \u542B \`\\\`\u3001\u7A7A\u6BB5\u3001\`.\`\u3001\`..\`\u3002
- \u6587\u672C\u6587\u4EF6\uFF08\`.jsx\`\u3001\`.js\`\u3001\`.scss\`\u3001\`.css\`\u3001\`.json\`\u3001\`.svg\`\u3001\`.txt\`\u3001\`.md\`\uFF09\u76F4\u63A5\u4F20\u5B57\u7B26\u4E32\u3002
- \u56FE\u7247\u7B49\u4E8C\u8FDB\u5236\u8D44\u6E90\uFF08\`.png\`\u3001\`.jpg\`\u3001\`.jpeg\`\u3001\`.gif\`\u3001\`.webp\`\u3001\`.avif\`\u3001\`.bmp\`\u3001\`.ico\`\uFF09\u4F20 \`data:image/...;base64,...\` \u5B57\u7B26\u4E32\u3002
- \u9759\u6001\u8D44\u6E90 MUST NOT \u5199\u5165 \`manifest.json\`\uFF0C\u6E90\u7801\u901A\u8FC7 \`assets\` \u8BFB\u53D6\u3002
- \u63A8\u8350\u76EE\u5F55\uFF1A\`manifest.json\`\u3001\`src/index.jsx\`\u3001\`src/components/<Name>/...\`\u3001\`src/assets/...\`\u3001\`styles/index.scss\`\u3002

## manifest.json

\`\`\`json
{
  "specVersion": "1.0.0",
  "name": "UserCard",
  "displayName": "\u7528\u6237\u5361\u7247",
  "version": "1.0.0",
  "description": "\u5C55\u793A\u7528\u6237\u57FA\u7840\u4FE1\u606F",
  "remotes": [],
  "entry": "src/index.jsx",
  "scope": {},
  "libs": [],
  "dependencies": {},
  "components": {},
  "styles": [],
  "styleDependencies": [],
  "props": {
    "schema": { "type": "object", "properties": {} },
    "defaults": {}
  }
}
\`\`\`

- \u5305\u7EA7\u5B57\u6BB5\uFF1A\`specVersion\` \u56FA\u5B9A \`"1.0.0"\`\uFF1B\`name\` MUST \u5339\u914D \`^[A-Z][A-Za-z0-9]*$\`\uFF1B\`version\` \u975E\u7A7A semver\uFF1B\`displayName\` / \`description\` \u53EF\u9009\uFF1B\`remotes\` \u4E3A\u8FDC\u7A0B\u5BB9\u5668\u6CE8\u518C\u8868\u3002
- \u6839\u5BF9\u8C61\u540C\u65F6\u662F\u6839\u7EC4\u4EF6\u5B9A\u4E49\uFF0C\u5B57\u6BB5\u4E0E\u5B50\u7EC4\u4EF6\u5B9A\u4E49\u5B8C\u5168\u540C\u6784\uFF1A

| \u5B57\u6BB5 | \u8BF4\u660E |
| --- | --- |
| \`entry\` | \u672C\u7EC4\u4EF6 JSX \u8868\u8FBE\u5F0F\u6587\u4EF6\uFF08\`.jsx\`/\`.js\`\uFF09\uFF0CMUST \u5B58\u5728\u4E8E files |
| \`scope\` | \u672C\u5C42\u8FDC\u7A0B\u7EC4\u4EF6\u6CE8\u5165\uFF1A\`{ "FormInfo": "components-core:FormInfo" }\`\uFF08token \u5F62\u5982 \`remote:Module\` \u6216 \`remote:Module@Export\`\uFF09 |
| \`libs\` | \u672C\u5C42\u5DE5\u5177\u5E93\uFF1A\`[{ "name": "lodash", "alias": ["_"], "version": "4.17.23" }]\`\uFF1B\`React\`/\`Antd\` \u5185\u7F6E\u4E0D\u53EF\u58F0\u660E |
| \`dependencies\` | \u672C\u5C42\u672C\u5730\u5DE5\u5177\uFF1A\`{ "formatName": "src/utils/format.js" }\`\uFF0C\u6587\u4EF6\u5185\u5BB9\u4E3A\u5355\u4E00\u8868\u8FBE\u5F0F\uFF08\u5982\u7BAD\u5934\u51FD\u6570\uFF09 |
| \`components\` | \u672C\u5C42\u5B50\u7EC4\u4EF6\uFF1A\`{ "Header": { ...\u540C\u6784\u7EC4\u4EF6\u5B9A\u4E49... } }\`\uFF0C\u952E MUST \u5339\u914D \`^[A-Z][A-Za-z0-9]*$\` |
| \`styles\` | \u672C\u5C42\u6CE8\u5165\u6837\u5F0F\u5217\u8868\uFF0C\u4EC5 \`.css\`/\`.scss\`\uFF0C\u6309\u987A\u5E8F\u6CE8\u5165 |
| \`styleDependencies\` | \u4EC5\u88AB \`@use\`/\`@forward\`/\`@import\` \u5F15\u7528\u7684 \`.scss\` partial\uFF0C\u4E0D\u5355\u72EC\u6CE8\u5165\uFF0C\u4E14\u4E0E \`styles\` \u65E0\u4EA4\u96C6 |
| \`props\` | \`schema\`\uFF08JSON Schema\uFF0C\`type\` \u5FC5\u987B\u4E3A \`object\`\uFF09\u4E0E \`defaults\`\uFF1B\`x-live-type: "function"\` \u58F0\u660E\u51FD\u6570\u53C2\u6570\uFF08\u672A\u4F20\u65F6\u6CE8\u5165 \`() => null\`\uFF09 |

## JSX \u89C4\u8303\uFF08\u91CD\u8981\uFF09

1. \u6BCF\u4E2A\u5165\u53E3/\u5B50\u7EC4\u4EF6/\u4F9D\u8D56\u6587\u4EF6 MUST \u662F**\u5355\u4E00\u8868\u8FBE\u5F0F**\uFF0C\u4E0D\u8981\u5199 \`export default\`\u3001\`import\`\u3001\`function\` \u58F0\u660E\u6216 \`render()\` \u8C03\u7528\u3002
   - \u5165\u53E3\u793A\u4F8B\uFF1A\`<Antd.Card title={props.title}><Header name={formatName(props.title)} /></Antd.Card>\`
   - \u4F9D\u8D56\u6587\u4EF6\u793A\u4F8B\uFF1A\`name => String(name || '').trim()\`
2. \u6BCF\u5C42\u53EF\u7528\u81EA\u7531\u53D8\u91CF\uFF08\u4EC5\u672C\u5C42\u58F0\u660E\uFF09\uFF1A\`React\`\u3001\`Antd\`\u3001\`props\`\u3001\`PureGlobal\`\u3001\`assets\`\u3001\u672C\u5C42 \`libs\` \u540D/alias\u3001\u672C\u5C42 \`scope\` \u952E\u3001\u672C\u5C42 \`dependencies\` \u952E\u3001\u672C\u5C42 \`components\` \u952E\u3002
3. **\u5C42\u9694\u79BB**\uFF1A\u5B50\u7EC4\u4EF6\u4E0D\u7EE7\u627F\u7236\u5C42\u7684 scope/libs/dependencies/components\uFF0C\u9700\u8981\u4EC0\u4E48\u5C31\u5728\u8BE5\u5C42\u81EA\u5DF1\u58F0\u660E\uFF1B\u540C\u4E00\u5C42\u6CE8\u5165\u540D\u4E0D\u5F97\u91CD\u590D\u3001\u4E0D\u5F97\u4E0E\u5185\u7F6E\u540D\u51B2\u7A81\u3002
4. \u6837\u5F0F\u53EA\u4ECE\u6E05\u5355\u7684 \`styles\`/\`styleDependencies\` \u8FDB\u5165\uFF0CJSX \u4E2D\u4E0D\u8981 import \u6837\u5F0F\uFF1BSCSS \u53EA\u80FD\u5F15\u7528\u672C\u7EC4\u4EF6 styles \u222A styleDependencies \u5185\u7684\u6587\u4EF6\u3002
5. \u4F7F\u7528\u8FDC\u7A0B\u7EC4\u4EF6\u65F6\u5728 \`remotes\` \u58F0\u660E\u5BB9\u5668\u5E76\u5728 \`scope\` \u4E2D\u5F15\u7528\uFF0C\u4F8B\u5982\uFF1A

\`\`\`json
{
  "remotes": [
    {
      "remote": "components-core",
      "url": "https://cdn.leapin-ai.com",
      "tpl": "{{url}}/components/@kne-components/{{remote}}/{{version}}/build",
      "defaultVersion": "0.7.20"
    }
  ],
  "scope": { "FormInfo": "components-core:FormInfo" }
}
\`\`\`

6. \u9759\u6001\u8D44\u6E90\u901A\u8FC7 \`assets\` \u8BFB\u53D6\uFF1A\`assets.url('src/assets/mark.svg')\`\u3001\`assets.text('src/data/a.txt')\`\u3001\`assets.json('src/data/items.json')\`\u3002

## \u5B8C\u6574\u793A\u4F8B\uFF08files \u53C2\u6570\uFF09

\`\`\`json
{
  "manifest": {
    "specVersion": "1.0.0",
    "name": "HelloCard",
    "displayName": "Hello Card",
    "version": "1.0.0",
    "description": "\u793A\u4F8B\u5361\u7247",
    "remotes": [],
    "entry": "src/index.jsx",
    "scope": {},
    "libs": [],
    "dependencies": {},
    "components": {
      "Badge": {
        "entry": "src/Badge.jsx",
        "scope": {},
        "libs": [],
        "dependencies": {},
        "components": {},
        "styles": ["styles/badge.css"],
        "styleDependencies": [],
        "props": {
          "schema": { "type": "object", "properties": { "text": { "type": "string", "default": "Live" } } },
          "defaults": { "text": "Live" }
        }
      }
    },
    "styles": [],
    "styleDependencies": [],
    "props": {
      "schema": { "type": "object", "properties": { "title": { "type": "string", "default": "Hello .live" } } },
      "defaults": { "title": "Hello .live" }
    }
  },
  "files": {
    "src/index.jsx": "<Antd.Card title={props.title}><Badge /></Antd.Card>\\n",
    "src/Badge.jsx": "<Antd.Tag color=\\"blue\\" className=\\"live-badge-demo\\">{props.text}</Antd.Tag>\\n",
    "styles/badge.css": ".live-badge-demo { display: inline-block; }\\n"
  }
}
\`\`\`

## \u5E38\u89C1\u6821\u9A8C\u9519\u8BEF

- \`\u7F3A\u5C11\u5165\u53E3\u6587\u4EF6\` / \`\u7F3A\u5C11\u4F9D\u8D56\u6587\u4EF6\` / \`\u7F3A\u5C11\u6837\u5F0F\u6587\u4EF6\`\uFF1A\u6E05\u5355\u58F0\u660E\u4E86\u8DEF\u5F84\u4F46 files \u91CC\u6CA1\u6709\u3002
- \`\u6CE8\u5165\u540D\u4E0E\u5185\u7F6E\u540D\u51B2\u7A81\` / \`\u6CE8\u5165\u540D\u91CD\u590D\`\uFF1A\u540C\u4E00\u5C42\u6CE8\u5165\u540D\u51B2\u7A81\uFF08\u6CE8\u610F libs alias \u4E0E scope \u952E\uFF09\u3002
- \`scope \u5F15\u7528\u4E86\u672A\u58F0\u660E\u7684 remote\`\uFF1A\u5148\u5728 \`remotes\` \u4E2D\u58F0\u660E\uFF08\`components-core\` \u53EF\u7701\u7565\u58F0\u660E\uFF09\u3002
- \`\u975E\u6CD5\u6587\u4EF6\u8DEF\u5F84\`\uFF1A\u8DEF\u5F84\u4E0D\u7B26\u5408\u4E0A\u8FF0\u8DEF\u5F84\u89C4\u5219\u3002
- \`styles \u4E0E styleDependencies \u91CD\u590D\` / \`styleDependencies \u8DEF\u5F84\u65E0\u6548\`\uFF1Apartial \u5FC5\u987B\u662F \`.scss\` \u4E14\u4E0D\u80FD\u540C\u65F6\u5728 styles\u3002
`;

// backend/mcp/constants.ts
var LIVE_SPEC_VERSION = "1.0.0";
var LIVE_STORAGE_PREFIX = "LIVEPKG1:";
var LIVE_MAX_DEPTH = 8;
var LIVE_MAX_ZIP_ENTRIES = 200;
var LIVE_MAX_UNPACKED_BYTES = 10 * 1024 * 1024;
var LIVE_MAX_COMPRESSION_RATIO = 100;
var LIVE_BUILTINS = ["React", "Antd", "props", "render", "PureGlobal", "assets"];
var NAME_REG = /^[A-Z][A-Za-z0-9]*$/;
var IDENT_REG = /^[A-Za-z_$][\w$]*$/;
var COMPONENT_NAME_REG = /^[A-Z][A-Za-z0-9]*$/;
var REMOTE_TOKEN_REG = /^[^\s:]+:[^\s:@]+(@[A-Za-z_$][\w$]*)?$/;

// backend/base64.ts
var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function toBase64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[(a & 3) << 4 | b >> 4];
    out += i + 1 < bytes.length ? B64[(b & 15) << 2 | c >> 6] : "=";
    out += i + 2 < bytes.length ? B64[c & 63] : "=";
  }
  return out;
}
function fromBase64(text) {
  const clean = String(text || "").replace(/\s/g, "");
  const size = Math.floor(clean.length / 4) * 4;
  const out = new Uint8Array(Math.max(0, size / 4 * 3 - (clean[size - 2] === "=" ? 1 : 0) - (clean[size - 1] === "=" ? 1 : 0)));
  let pos = 0;
  for (let i = 0; i < size; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === "=" ? -1 : B64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === "=" ? -1 : B64.indexOf(clean[i + 3]);
    if (a < 0 || b < 0) throw new Error("invalid base64");
    if (pos < out.length) out[pos++] = a << 2 | b >> 4;
    if (c >= 0 && pos < out.length) out[pos++] = (b & 15) << 4 | c >> 2;
    if (d >= 0 && pos < out.length) out[pos++] = (c & 3) << 6 | d;
  }
  return out;
}

// backend/mcp/assets.ts
var MIME = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
  json: "application/json",
  txt: "text/plain",
  md: "text/markdown"
};
var BINARY_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i;
var DATA_URL = /^data:([^;,]+)?(;base64)?,(.*)$/s;
var isBinaryAssetPath = (path2) => BINARY_EXT.test(path2 || "");
var isDataUrl = (value) => typeof value === "string" && DATA_URL.test(value);
var mimeOf = (path2) => {
  const ext = String(path2 || "").split(".").pop()?.toLowerCase() || "";
  return MIME[ext] || "application/octet-stream";
};
var encodeUtf8 = (value) => new TextEncoder().encode(String(value ?? ""));
var decodeUtf8 = (bytes) => new TextDecoder().decode(bytes);
var bytesToDataUrl = (bytes, mime) => `data:${mime || "application/octet-stream"};base64,${toBase64(bytes)}`;
var dataUrlToBytes = (value) => {
  const match = String(value || "").match(DATA_URL);
  if (!match) {
    return encodeUtf8(String(value ?? ""));
  }
  if (match[2]) {
    return fromBase64(match[3]);
  }
  return encodeUtf8(decodeURIComponent(match[3]));
};
var isUtf8Bytes = (bytes) => {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
};

// backend/mcp/zip.ts
var crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let j = 0; j < 8; j += 1) {
      crc = crc & 1 ? 3988292384 ^ crc >>> 1 : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();
var crc32 = (bytes) => {
  let crc = 4294967295;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = crcTable[(crc ^ bytes[i]) & 255] ^ crc >>> 8;
  }
  return (crc ^ 4294967295) >>> 0;
};
var concatBytes = (chunks) => {
  const total = chunks.reduce((sum, item) => sum + item.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((item) => {
    out.set(item, offset);
    offset += item.length;
  });
  return out;
};
var u16 = (value) => {
  const bytes = new Uint8Array(2);
  bytes[0] = value & 255;
  bytes[1] = value >>> 8 & 255;
  return bytes;
};
var u32 = (value) => {
  const bytes = new Uint8Array(4);
  bytes[0] = value & 255;
  bytes[1] = value >>> 8 & 255;
  bytes[2] = value >>> 16 & 255;
  bytes[3] = value >>> 24 & 255;
  return bytes;
};
var readU16 = (view, offset) => view.getUint16(offset, true);
var readU32 = (view, offset) => view.getUint32(offset, true);
var toUint8Array = (input) => {
  if (!input) return new Uint8Array();
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    const view = input;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  return new Uint8Array();
};
var isZipBytes = (input) => {
  const bytes = toUint8Array(input);
  return bytes.length >= 2 && bytes[0] === 80 && bytes[1] === 75;
};
var inflateRaw = async (bytes, maxBytes) => {
  if (typeof DecompressionStream === "function") {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error(`ZIP \u89E3\u538B\u603B\u5927\u5C0F\u8D85\u8FC7\u4E0A\u9650 ${LIVE_MAX_UNPACKED_BYTES} \u5B57\u8282`);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return concatBytes(chunks);
  }
  throw new Error("\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u89E3\u538B ZIP");
};
var packLiveZip = (files) => {
  const entries = Object.keys(files || {}).sort().map((name) => {
    const nameBytes = encodeUtf8(name);
    const value = files[name];
    const data = isDataUrl(value) ? dataUrlToBytes(value) : encodeUtf8(String(value ?? ""));
    return { name, nameBytes, data, crc: crc32(data) };
  });
  const locals = [];
  const centrals = [];
  let offset = 0;
  entries.forEach((entry) => {
    const local = concatBytes([
      u32(67324752),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(entry.crc),
      u32(entry.data.length),
      u32(entry.data.length),
      u16(entry.nameBytes.length),
      u16(0),
      entry.nameBytes,
      entry.data
    ]);
    locals.push(local);
    centrals.push(
      concatBytes([
        u32(33639248),
        u16(20),
        u16(20),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(entry.crc),
        u32(entry.data.length),
        u32(entry.data.length),
        u16(entry.nameBytes.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        entry.nameBytes
      ])
    );
    offset += local.length;
  });
  const central = concatBytes(centrals);
  const eocd = concatBytes([u32(101010256), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(central.length), u32(offset), u16(0)]);
  return concatBytes([...locals, central, eocd]);
};
var unpackLiveZip = async (input) => {
  const bytes = toUint8Array(input);
  if (!isZipBytes(bytes)) {
    throw new Error("\u4E0D\u662F\u6709\u6548\u7684 .live ZIP \u5305");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (readU32(view, i) === 101010256) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error("ZIP \u76EE\u5F55\u635F\u574F");
  }
  const count = readU16(view, eocd + 10);
  if (count > LIVE_MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP \u6587\u4EF6\u6570\u91CF\u8D85\u8FC7\u4E0A\u9650 ${LIVE_MAX_ZIP_ENTRIES}`);
  }
  let cursor = readU32(view, eocd + 16);
  let totalUnpacked = 0;
  const files = {};
  for (let i = 0; i < count; i += 1) {
    if (readU32(view, cursor) !== 33639248) {
      throw new Error("ZIP \u4E2D\u592E\u76EE\u5F55\u635F\u574F");
    }
    const method = readU16(view, cursor + 10);
    const compressedSize = readU32(view, cursor + 20);
    const unpackedSize = readU32(view, cursor + 24);
    const nameLength = readU16(view, cursor + 28);
    const extraLength = readU16(view, cursor + 30);
    const commentLength = readU16(view, cursor + 32);
    const localOffset = readU32(view, cursor + 42);
    const name = decodeUtf8(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (!name || name.endsWith("/")) continue;
    if (localOffset + 30 > bytes.length || readU32(view, localOffset) !== 67324752) {
      throw new Error(`ZIP \u672C\u5730\u5934\u635F\u574F: ${name}`);
    }
    const localNameLength = readU16(view, localOffset + 26);
    const localExtraLength = readU16(view, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > bytes.length) {
      throw new Error(`ZIP \u6570\u636E\u8D8A\u754C: ${name}`);
    }
    if (unpackedSize > LIVE_MAX_UNPACKED_BYTES - totalUnpacked) {
      throw new Error(`ZIP \u89E3\u538B\u603B\u5927\u5C0F\u8D85\u8FC7\u4E0A\u9650 ${LIVE_MAX_UNPACKED_BYTES} \u5B57\u8282`);
    }
    if (method === 8 && compressedSize > 0 && unpackedSize / compressedSize > LIVE_MAX_COMPRESSION_RATIO) {
      throw new Error(`ZIP \u538B\u7F29\u6BD4\u8D85\u8FC7\u4E0A\u9650 ${LIVE_MAX_COMPRESSION_RATIO}: ${name}`);
    }
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let data = compressed;
    if (method === 8) {
      data = await inflateRaw(compressed, LIVE_MAX_UNPACKED_BYTES - totalUnpacked);
    } else if (method !== 0) {
      throw new Error(`\u4E0D\u652F\u6301\u7684 ZIP \u538B\u7F29\u65B9\u5F0F: ${method}`);
    }
    totalUnpacked += data.length;
    if (totalUnpacked > LIVE_MAX_UNPACKED_BYTES) {
      throw new Error(`ZIP \u89E3\u538B\u603B\u5927\u5C0F\u8D85\u8FC7\u4E0A\u9650 ${LIVE_MAX_UNPACKED_BYTES} \u5B57\u8282`);
    }
    const path2 = name.replace(/\\/g, "/");
    files[path2] = isBinaryAssetPath(path2) || !isUtf8Bytes(data) ? bytesToDataUrl(data, mimeOf(path2)) : decodeUtf8(data);
  }
  return files;
};
var decodeLiveStorage = async (text) => {
  const raw = String(text || "");
  if (!raw.startsWith(LIVE_STORAGE_PREFIX)) {
    throw new Error("\u4E0D\u662F\u6709\u6548\u7684 LIVEPKG1 \u5B58\u50A8\u5185\u5BB9");
  }
  return unpackLiveZip(fromBase64(raw.slice(LIVE_STORAGE_PREFIX.length)));
};

// backend/mcp/package.ts
var normalizePackagePath = (value) => {
  if (typeof value !== "string" || !value || value.startsWith("/") || value.includes("\\")) {
    return null;
  }
  return value.split("/").some((segment) => segment === "" || segment === "." || segment === "..") ? null : value;
};
var createEmptyComponentDefinition = (entry = "src/index.jsx") => ({
  entry,
  scope: {},
  libs: [],
  dependencies: {},
  components: {},
  styles: [],
  styleDependencies: [],
  props: {
    schema: { type: "object", properties: {} },
    defaults: {}
  }
});
var normalizeComponentDefinition = (value) => {
  const source = value && typeof value === "object" ? value : {};
  return {
    entry: String(source.entry || ""),
    scope: source.scope && typeof source.scope === "object" ? source.scope : {},
    libs: Array.isArray(source.libs) ? source.libs : [],
    dependencies: source.dependencies && typeof source.dependencies === "object" ? source.dependencies : {},
    components: source.components && typeof source.components === "object" ? source.components : {},
    styles: Array.isArray(source.styles) ? source.styles : [],
    styleDependencies: Array.isArray(source.styleDependencies) ? source.styleDependencies : [],
    props: {
      schema: source.props?.schema && typeof source.props.schema === "object" ? source.props.schema : { type: "object", properties: {} },
      defaults: source.props?.defaults && typeof source.props.defaults === "object" ? source.props.defaults : {}
    }
  };
};
var normalizeManifest = (value) => {
  const source = value && typeof value === "object" ? value : {};
  return Object.assign(
    {
      specVersion: source.specVersion || "",
      name: source.name || "",
      displayName: source.displayName || "",
      version: source.version || "",
      description: source.description || "",
      remotes: Array.isArray(source.remotes) ? source.remotes : []
    },
    normalizeComponentDefinition(source)
  );
};
var stringifyManifest = (manifest) => `${JSON.stringify(manifest, null, 2)}
`;
var createEmptyManifest = () => Object.assign(
  {
    specVersion: LIVE_SPEC_VERSION,
    name: "LiveComponent",
    displayName: "Live Component",
    version: "1.0.0",
    description: "",
    remotes: []
  },
  createEmptyComponentDefinition()
);
var syncManifestFile = (pkg) => {
  const manifest = normalizeManifest(pkg.manifest);
  return {
    manifest,
    files: Object.assign({}, pkg.files, { "manifest.json": stringifyManifest(manifest) })
  };
};
var packageFromFiles = (files) => {
  const manifestText = files["manifest.json"];
  if (!manifestText) {
    throw new Error("\u5305\u5185\u7F3A\u5C11 manifest.json");
  }
  let manifest;
  try {
    manifest = JSON.parse(manifestText);
  } catch {
    throw new Error("manifest.json \u65E0\u6CD5\u89E3\u6790");
  }
  return {
    manifest: normalizeManifest(manifest),
    files: Object.assign({}, files)
  };
};
var decodeLivePackageText = async (text) => {
  const raw = String(text || "").trim();
  if (!raw.startsWith(LIVE_STORAGE_PREFIX)) {
    throw new Error("\u4E0D\u662F\u6709\u6548\u7684 LIVEPKG1 \u5B58\u50A8\u5185\u5BB9");
  }
  return packageFromFiles(await decodeLiveStorage(raw));
};
var decodeLivePackageBytes = async (bytes) => {
  if (!isZipBytes(bytes)) {
    throw new Error("\u4E0D\u662F\u6709\u6548\u7684 .live ZIP \u5305");
  }
  return packageFromFiles(await unpackLiveZip(bytes));
};

// backend/mcp/validate.ts
var pushError = (errors, message) => {
  errors.push(message);
};
var collectLayerNames = (definition) => {
  const names = [];
  Object.keys(definition.scope || {}).forEach((name) => names.push(name));
  (definition.libs || []).forEach((lib) => {
    if (lib?.name) names.push(String(lib.name));
    (Array.isArray(lib?.alias) ? lib.alias : []).forEach((alias) => names.push(String(alias)));
  });
  Object.keys(definition.dependencies || {}).forEach((name) => names.push(name));
  Object.keys(definition.components || {}).forEach((name) => names.push(name));
  return names;
};
var validateStyleList = (definition, files, errors, prefix) => {
  const styles = definition.styles || [];
  const partials = definition.styleDependencies || [];
  const seen = /* @__PURE__ */ new Set();
  styles.forEach((item) => {
    const path2 = normalizePackagePath(item);
    if (!path2 || !/\.(css|scss)$/.test(path2)) {
      pushError(errors, `${prefix}styles \u8DEF\u5F84\u65E0\u6548: ${String(item)}`);
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(files, path2)) {
      pushError(errors, `${prefix}\u7F3A\u5C11\u6837\u5F0F\u6587\u4EF6: ${path2}`);
    }
    seen.add(path2);
  });
  partials.forEach((item) => {
    const path2 = normalizePackagePath(item);
    if (!path2 || !path2.endsWith(".scss")) {
      pushError(errors, `${prefix}styleDependencies \u8DEF\u5F84\u65E0\u6548: ${String(item)}`);
      return;
    }
    if (seen.has(path2)) {
      pushError(errors, `${prefix}styles \u4E0E styleDependencies \u91CD\u590D: ${path2}`);
    }
    if (!Object.prototype.hasOwnProperty.call(files, path2)) {
      pushError(errors, `${prefix}\u7F3A\u5C11\u6837\u5F0F partial: ${path2}`);
    }
  });
};
var validateDefinition = (definition, files, errors, options) => {
  const { prefix, depth, entryStack, remotes } = options;
  if (depth > LIVE_MAX_DEPTH) {
    pushError(errors, `${prefix}\u5D4C\u5957\u6DF1\u5EA6\u8D85\u8FC7 ${LIVE_MAX_DEPTH}`);
    return;
  }
  const entry = normalizePackagePath(definition.entry);
  if (!entry) {
    pushError(errors, `${prefix}entry \u65E0\u6548`);
  } else if (!/\.(jsx|js)$/.test(entry)) {
    pushError(errors, `${prefix}entry \u5FC5\u987B\u662F .jsx \u6216 .js: ${entry}`);
  } else if (!Object.prototype.hasOwnProperty.call(files, entry)) {
    pushError(errors, `${prefix}\u7F3A\u5C11\u5165\u53E3\u6587\u4EF6: ${entry}`);
  } else if (entryStack.includes(entry)) {
    pushError(errors, `${prefix}\u7EC4\u4EF6\u5B9A\u4E49\u5B58\u5728\u5FAA\u73AF: ${entry}`);
  }
  Object.keys(definition.scope || {}).forEach((name) => {
    const token = definition.scope[name];
    if (!IDENT_REG.test(name)) {
      pushError(errors, `${prefix}scope \u540D\u65E0\u6548: ${name}`);
    }
    if (!REMOTE_TOKEN_REG.test(token || "")) {
      pushError(errors, `${prefix}scope token \u65E0\u6548: ${name}`);
      return;
    }
    const remoteName = String(token).split(":")[0];
    if (!remotes.has(remoteName) && remoteName !== "components-core") {
      pushError(errors, `${prefix}scope \u5F15\u7528\u4E86\u672A\u58F0\u660E\u7684 remote: ${remoteName}`);
    }
  });
  (definition.libs || []).forEach((lib, index) => {
    if (!lib || !IDENT_REG.test(String(lib.name || ""))) {
      pushError(errors, `${prefix}libs[${index}].name \u65E0\u6548`);
    }
    (Array.isArray(lib?.alias) ? lib.alias : []).forEach((alias) => {
      if (!IDENT_REG.test(String(alias))) {
        pushError(errors, `${prefix}libs alias \u65E0\u6548: ${String(alias)}`);
      }
    });
  });
  Object.keys(definition.dependencies || {}).forEach((name) => {
    const path2 = normalizePackagePath(definition.dependencies[name]);
    if (!IDENT_REG.test(name)) {
      pushError(errors, `${prefix}dependencies \u540D\u65E0\u6548: ${name}`);
    }
    if (!path2 || !Object.prototype.hasOwnProperty.call(files, path2)) {
      pushError(errors, `${prefix}\u7F3A\u5C11\u4F9D\u8D56\u6587\u4EF6: ${String(definition.dependencies[name])}`);
    } else if (!/\.(js|jsx)$/.test(path2)) {
      pushError(errors, `${prefix}dependencies \u5FC5\u987B\u662F .js \u6216 .jsx: ${path2}`);
    }
  });
  const names = collectLayerNames(definition);
  const seen = /* @__PURE__ */ new Set();
  names.forEach((name) => {
    if (LIVE_BUILTINS.includes(name)) {
      pushError(errors, `${prefix}\u6CE8\u5165\u540D\u4E0E\u5185\u7F6E\u540D\u51B2\u7A81: ${name}`);
    }
    if (seen.has(name)) {
      pushError(errors, `${prefix}\u6CE8\u5165\u540D\u91CD\u590D: ${name}`);
    }
    seen.add(name);
  });
  if (definition.props?.schema && definition.props.schema.type && definition.props.schema.type !== "object") {
    pushError(errors, `${prefix}props.schema.type \u5FC5\u987B\u4E3A object`);
  }
  validateStyleList(definition, files, errors, prefix);
  const nextStack = entry ? entryStack.concat(entry) : entryStack;
  Object.keys(definition.components || {}).forEach((name) => {
    if (!COMPONENT_NAME_REG.test(name)) {
      pushError(errors, `${prefix}components \u540D\u65E0\u6548: ${name}`);
      return;
    }
    validateDefinition(normalizeComponentDefinition(definition.components[name]), files, errors, {
      prefix: `${prefix}${name}.`,
      depth: depth + 1,
      entryStack: nextStack,
      remotes
    });
  });
};
var validateLivePackage = (pkg, { hostRemotes = [] } = {}) => {
  const errors = [];
  if (!pkg || typeof pkg !== "object") {
    return { ok: false, errors: ["\u5305\u5185\u5BB9\u65E0\u6548"], manifest: normalizeManifest(null) };
  }
  const files = pkg.files && typeof pkg.files === "object" ? pkg.files : {};
  const manifest = normalizeManifest(pkg.manifest);
  const remotes = new Set(
    (manifest.remotes || []).map((item) => item?.remote).filter((item) => typeof item === "string" && Boolean(item)).concat(hostRemotes)
  );
  if (manifest.specVersion !== LIVE_SPEC_VERSION) {
    pushError(errors, `specVersion \u5FC5\u987B\u4E3A ${LIVE_SPEC_VERSION}`);
  }
  if (!NAME_REG.test(manifest.name || "")) {
    pushError(errors, "name \u5FC5\u987B\u5339\u914D ^[A-Z][A-Za-z0-9]*$");
  }
  if (!String(manifest.version || "").trim()) {
    pushError(errors, "version \u4E0D\u80FD\u4E3A\u7A7A");
  }
  const remoteNames = [];
  (manifest.remotes || []).forEach((item, index) => {
    const remote = item?.remote;
    if (!remote) {
      pushError(errors, `remotes[${index}].remote \u4E0D\u80FD\u4E3A\u7A7A`);
      return;
    }
    if (remoteNames.includes(String(remote))) {
      pushError(errors, `remote \u91CD\u590D: ${String(remote)}`);
    }
    remoteNames.push(String(remote));
  });
  Object.keys(files).forEach((path2) => {
    if (!normalizePackagePath(path2)) {
      pushError(errors, `\u975E\u6CD5\u6587\u4EF6\u8DEF\u5F84: ${path2}`);
    }
  });
  validateDefinition(manifest, files, errors, {
    prefix: "",
    depth: 0,
    entryStack: [],
    remotes
  });
  return { ok: errors.length === 0, errors, manifest };
};

// backend/mcp/tools.ts
var isRecord2 = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
var normalizeSlashes = (value) => value.replace(/\\/g, "/");
var isAbsolutePath = (value) => value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value);
var dirOf = (value) => {
  const normalized = normalizeSlashes(value);
  const index = normalized.lastIndexOf("/");
  if (index < 0) return ".";
  return index === 0 ? "/" : normalized.slice(0, index);
};
var expandPath = (raw, ctx) => {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (value === "~") return normalizeSlashes(ctx.getHomeDir());
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return `${normalizeSlashes(ctx.getHomeDir())}/${value.slice(2)}`;
  }
  return normalizeSlashes(value);
};
var resolvePackagePath = async (rawPath, ctx, defaultName) => {
  let target = typeof rawPath === "string" ? expandPath(rawPath, ctx) : "";
  if (!target) {
    if (!defaultName) throw new Error("\u7F3A\u5C11 path \u53C2\u6570");
    const dataDir = normalizeSlashes(await ctx.getDataDir());
    target = `${dataDir}/packages/${defaultName}.live`;
  }
  if (!isAbsolutePath(target)) {
    const active = ctx.getActiveDocument();
    const base = active?.path ? dirOf(expandPath(active.path, ctx)) : normalizeSlashes(await ctx.getDataDir());
    target = `${base}/${target}`;
  }
  if (!target.toLowerCase().endsWith(".live")) {
    target = `${target}.live`;
  }
  return normalizeSlashes(target);
};
var ensureParentDir = async (target, ctx) => {
  const parent = dirOf(target);
  if (parent && parent !== "/" && parent !== ".") {
    await ctx.fs.makeDir(parent, true);
  }
};
var parseManifestArg = (value) => {
  if (value === void 0 || value === null) return null;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (!isRecord2(parsed)) throw new Error("manifest \u5FC5\u987B\u662F JSON \u5BF9\u8C61");
      return parsed;
    } catch (error) {
      throw new Error(`manifest \u89E3\u6790\u5931\u8D25: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!isRecord2(value)) throw new Error("manifest \u5FC5\u987B\u662F\u5BF9\u8C61\u6216 JSON \u5B57\u7B26\u4E32");
  return value;
};
var parseFilesArg = (value) => {
  if (!isRecord2(value)) throw new Error("files \u5FC5\u987B\u662F { \u5305\u5185\u8DEF\u5F84: \u5185\u5BB9 } \u5BF9\u8C61");
  const result = {};
  Object.keys(value).forEach((key) => {
    const content = value[key];
    if (typeof content !== "string") {
      throw new Error(`files["${key}"] \u5FC5\u987B\u662F\u5B57\u7B26\u4E32\uFF08\u6587\u672C\u5185\u5BB9\u6216 data URL\uFF09`);
    }
    result[key] = content;
  });
  return result;
};
var deriveName = (rawPath) => {
  const base = normalizeSlashes(rawPath).split("/").pop() || "";
  const stem = base.replace(/\.live$/i, "");
  const pascal = stem.split(/[^A-Za-z0-9]+/).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join("");
  return /^[A-Z][A-Za-z0-9]*$/.test(pascal) ? pascal : "";
};
var inferEntry = (files) => {
  if (Object.prototype.hasOwnProperty.call(files, "src/index.jsx")) return "src/index.jsx";
  if (Object.prototype.hasOwnProperty.call(files, "src/index.js")) return "src/index.js";
  const keys = Object.keys(files).sort();
  return keys.find((key) => /^src\/[^/]+\.(jsx|js)$/.test(key)) || keys.find((key) => /\.(jsx|js)$/.test(key)) || "";
};
var readPackageAt = async (target, ctx) => {
  const bytes = await ctx.fs.readFile(target);
  return decodeLivePackageBytes(bytes);
};
var writePackageAt = async (target, pkg, ctx) => {
  const synced = syncManifestFile(pkg);
  await ensureParentDir(target, ctx);
  await ctx.fs.writeFile(target, packLiveZip(synced.files));
};
var splitFilesForOutput = (files, includeAssets) => {
  const textFiles = {};
  const binaryFiles = [];
  Object.keys(files).sort().forEach((key) => {
    if (key === "manifest.json") return;
    const value = files[key];
    if (!includeAssets && isDataUrl(value)) {
      const match = /^data:([^;,]+)/.exec(value);
      binaryFiles.push({ path: key, mime: match ? match[1] : "application/octet-stream" });
      return;
    }
    textFiles[key] = value;
  });
  return { textFiles, binaryFiles };
};
var createPackageTool = async (args, ctx) => {
  const inputFiles = parseFilesArg(args.files);
  const files = { ...inputFiles };
  let manifestInput = parseManifestArg(args.manifest);
  if (!manifestInput && typeof files["manifest.json"] === "string") {
    try {
      manifestInput = JSON.parse(files["manifest.json"]);
    } catch {
      throw new Error('files["manifest.json"] \u65E0\u6CD5\u89E3\u6790\u4E3A JSON');
    }
  }
  delete files["manifest.json"];
  const explicitName = typeof args.name === "string" && args.name.trim() ? args.name.trim() : "";
  const nameFromPath = typeof args.path === "string" && args.path ? deriveName(args.path) : "";
  const fallbackName = explicitName || nameFromPath || "LiveComponent";
  const base = normalizeManifest(manifestInput || {});
  const manifest = { ...base };
  manifest.specVersion = manifest.specVersion || LIVE_SPEC_VERSION;
  manifest.name = manifest.name || fallbackName;
  manifest.displayName = manifest.displayName || (typeof args.display_name === "string" && args.display_name.trim() ? args.display_name.trim() : "") || manifest.name;
  manifest.version = manifest.version || (typeof args.version === "string" && args.version.trim() ? args.version.trim() : "1.0.0");
  manifest.description = manifest.description || (typeof args.description === "string" ? args.description : "");
  if ((!Array.isArray(manifest.remotes) || !manifest.remotes.length) && Array.isArray(args.remotes)) {
    manifest.remotes = args.remotes;
  }
  if (!manifest.entry) {
    manifest.entry = inferEntry(files);
  }
  const normalized = normalizeManifest(manifest);
  const pkg = {
    manifest: normalized,
    files: { ...files, "manifest.json": stringifyManifest(normalized) }
  };
  const validation = validateLivePackage(pkg);
  if (!validation.ok) {
    return {
      ok: false,
      written: false,
      errors: validation.errors,
      manifest: normalized,
      message: "\u6821\u9A8C\u672A\u901A\u8FC7\uFF0C\u672A\u5199\u5165\u6587\u4EF6\uFF1B\u8BF7\u6309 errors \u4FEE\u6B63\u540E\u91CD\u8BD5"
    };
  }
  const target = await resolvePackagePath(args.path, ctx, normalized.name);
  await writePackageAt(target, pkg, ctx);
  if (args.open_in_studio === true) {
    await ctx.openInStudio(target);
  }
  return {
    ok: true,
    written: true,
    path: target,
    manifest: normalized,
    files: Object.keys(pkg.files).sort(),
    validation: { ok: true, errors: [] }
  };
};
var updatePackageTool = async (args, ctx) => {
  if (typeof args.path !== "string" || !args.path.trim()) {
    throw new Error("\u7F3A\u5C11 path \u53C2\u6570");
  }
  const target = await resolvePackagePath(args.path, ctx);
  const existing = await readPackageAt(target, ctx);
  const files = { ...existing.files };
  let manifest = existing.manifest;
  const manifestPatch = parseManifestArg(args.manifest);
  if (manifestPatch) {
    manifest = normalizeManifest({ ...manifest, ...manifestPatch });
  }
  if (args.files !== void 0) {
    const incoming = parseFilesArg(args.files);
    if (typeof incoming["manifest.json"] === "string") {
      const parsed = parseManifestArg(incoming["manifest.json"]);
      if (parsed) manifest = normalizeManifest(parsed);
      delete incoming["manifest.json"];
    }
    Object.assign(files, incoming);
  }
  if (Array.isArray(args.remove_files)) {
    args.remove_files.forEach((item) => {
      const key = String(item);
      if (key !== "manifest.json") delete files[key];
    });
  }
  const next = {
    manifest: normalizeManifest(manifest),
    files: { ...files, "manifest.json": stringifyManifest(normalizeManifest(manifest)) }
  };
  const validation = validateLivePackage(next);
  if (!validation.ok) {
    return {
      ok: false,
      written: false,
      path: target,
      errors: validation.errors,
      message: "\u6821\u9A8C\u672A\u901A\u8FC7\uFF0C\u672A\u5199\u5165\u6587\u4EF6\uFF1B\u8BF7\u6309 errors \u4FEE\u6B63\u540E\u91CD\u8BD5"
    };
  }
  await writePackageAt(target, next, ctx);
  if (args.open_in_studio === true) {
    await ctx.openInStudio(target);
  }
  return {
    ok: true,
    written: true,
    path: target,
    manifest: validation.manifest,
    files: Object.keys(next.files).sort(),
    validation: { ok: true, errors: [] }
  };
};
var readPackageTool = async (args, ctx) => {
  if (typeof args.path !== "string" || !args.path.trim()) {
    throw new Error("\u7F3A\u5C11 path \u53C2\u6570");
  }
  const target = await resolvePackagePath(args.path, ctx);
  const pkg = await readPackageAt(target, ctx);
  const validation = validateLivePackage(pkg);
  const includeAssets = args.include_assets !== false;
  const { textFiles, binaryFiles } = splitFilesForOutput(pkg.files, includeAssets);
  return {
    path: target,
    manifest: pkg.manifest,
    files: textFiles,
    ...includeAssets ? {} : { binary_files: binaryFiles },
    validation: { ok: validation.ok, errors: validation.errors }
  };
};
var validatePackageTool = async (args, ctx) => {
  if (typeof args.path === "string" && args.path.trim()) {
    const target = await resolvePackagePath(args.path, ctx);
    const pkg2 = await readPackageAt(target, ctx);
    const validation2 = validateLivePackage(pkg2);
    return { path: target, ok: validation2.ok, errors: validation2.errors, manifest: validation2.manifest };
  }
  if (args.manifest === void 0 && args.files === void 0) {
    throw new Error("\u9700\u8981\u63D0\u4F9B path\uFF0C\u6216\u5185\u8054\u7684 manifest / files");
  }
  const files = args.files !== void 0 ? parseFilesArg(args.files) : {};
  let manifestInput = parseManifestArg(args.manifest);
  if (!manifestInput && typeof files["manifest.json"] === "string") {
    try {
      manifestInput = JSON.parse(files["manifest.json"]);
    } catch {
      throw new Error('files["manifest.json"] \u65E0\u6CD5\u89E3\u6790\u4E3A JSON');
    }
  }
  delete files["manifest.json"];
  const manifest = normalizeManifest(manifestInput || createEmptyManifest());
  const pkg = {
    manifest,
    files: { ...files, "manifest.json": stringifyManifest(manifest) }
  };
  const validation = validateLivePackage(pkg);
  return { ok: validation.ok, errors: validation.errors, manifest: validation.manifest };
};
var listPackagesTool = async (args, ctx) => {
  const active = ctx.getActiveDocument();
  let directory = typeof args.directory === "string" && args.directory.trim() ? expandPath(args.directory, ctx) : active?.path ? dirOf(expandPath(active.path, ctx)) : normalizeSlashes(await ctx.getDataDir());
  if (!isAbsolutePath(directory)) {
    directory = `${normalizeSlashes(await ctx.getDataDir())}/${directory}`;
  }
  directory = normalizeSlashes(directory).replace(/\/+$/, "") || "/";
  const recursive = args.recursive === true;
  const packages = [];
  const maxCount = 200;
  const walk = async (current, depth) => {
    if (packages.length >= maxCount) return;
    let entries;
    try {
      entries = await ctx.fs.readDir(current);
    } catch {
      return;
    }
    const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of sorted) {
      if (packages.length >= maxCount) return;
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = `${current}/${entry.name}`;
      if (entry.isDirectory) {
        if (recursive && depth < 4) await walk(full, depth + 1);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith(".live")) continue;
      let size = 0;
      try {
        size = (await ctx.fs.stat(full)).size;
      } catch {
      }
      packages.push({ path: full, name: entry.name, size });
    }
  };
  await walk(directory, 0);
  return { directory, count: packages.length, packages };
};
var openInStudioTool = async (args, ctx) => {
  if (typeof args.path !== "string" || !args.path.trim()) {
    throw new Error("\u7F3A\u5C11 path \u53C2\u6570");
  }
  const target = await resolvePackagePath(args.path, ctx);
  const stat = await ctx.fs.stat(target);
  if (!stat.isFile) throw new Error(`\u6587\u4EF6\u4E0D\u5B58\u5728: ${target}`);
  await ctx.openInStudio(target);
  return { ok: true, path: target, message: "\u5DF2\u5728 Live Studio \u7A97\u53E3\u4E2D\u6253\u5F00" };
};
var getActiveDocumentTool = async (args, ctx) => {
  const doc = ctx.getActiveDocument();
  if (!doc || !doc.content) {
    return { open: false, message: "Live Studio \u5F53\u524D\u6CA1\u6709\u6253\u5F00\u7684\u6587\u6863" };
  }
  if (!doc.content.startsWith(LIVE_STORAGE_PREFIX)) {
    return {
      open: true,
      name: doc.name,
      path: doc.path,
      valid: false,
      message: "\u5F53\u524D\u6587\u6863\u4E0D\u662F LIVEPKG1 \u7F16\u7801\u7684 .live \u5305"
    };
  }
  try {
    const pkg = await decodeLivePackageText(doc.content);
    const validation = validateLivePackage(pkg);
    const includeAssets = args.include_assets !== false;
    const { textFiles, binaryFiles } = splitFilesForOutput(pkg.files, includeAssets);
    return {
      open: true,
      name: doc.name,
      path: doc.path,
      manifest: pkg.manifest,
      files: textFiles,
      ...includeAssets ? {} : { binary_files: binaryFiles },
      validation: { ok: validation.ok, errors: validation.errors }
    };
  } catch (error) {
    return {
      open: true,
      name: doc.name,
      path: doc.path,
      valid: false,
      message: error instanceof Error ? error.message : String(error)
    };
  }
};
var createTools = () => [
  {
    name: "live_get_guide",
    description: "\u83B7\u53D6 .live \u7EC4\u4EF6\u5305\u89C4\u8303\u4E0E\u7F16\u5199\u6307\u5357\uFF08manifest \u7ED3\u6784\u3001JSX \u7EA6\u675F\u3001\u6837\u5F0F\u3001props\u3001assets\u3001\u5B8C\u6574\u793A\u4F8B\uFF09\u3002\u751F\u6210\u6216\u7F16\u8F91 Live \u7EC4\u4EF6\u524D\u5148\u8C03\u7528\u4E00\u6B21\u3002",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => LIVE_GUIDE
  },
  {
    name: "live_list_packages",
    description: "\u5217\u51FA\u76EE\u5F55\u4E0B\u7684 .live \u7EC4\u4EF6\u5305\u6587\u4EF6\u3002\u9ED8\u8BA4\u5217\u51FA\u5F53\u524D\u6253\u5F00\u6587\u6863\u6240\u5728\u76EE\u5F55\uFF08\u5426\u5219\u4E3A\u5E94\u7528\u6570\u636E\u76EE\u5F55\uFF09\u3002",
    inputSchema: {
      type: "object",
      properties: {
        directory: { type: "string", description: "\u76EE\u5F55\u8DEF\u5F84\uFF08\u652F\u6301 ~ \u5F00\u5934\uFF09\uFF1B\u7701\u7565\u65F6\u4F7F\u7528\u5F53\u524D\u6587\u6863\u76EE\u5F55\u6216\u5E94\u7528\u6570\u636E\u76EE\u5F55" },
        recursive: { type: "boolean", description: "\u662F\u5426\u9012\u5F52\u5B50\u76EE\u5F55\uFF08\u6700\u591A 4 \u5C42\uFF09\uFF0C\u9ED8\u8BA4 false" }
      },
      additionalProperties: false
    },
    handler: listPackagesTool
  },
  {
    name: "live_read_package",
    description: "\u8BFB\u53D6\u5E76\u89E3\u7801 .live \u7EC4\u4EF6\u5305\uFF0C\u8FD4\u56DE manifest\u3001\u5305\u5185\u6587\u4EF6\u4E0E\u6821\u9A8C\u7ED3\u679C\u3002\u4E8C\u8FDB\u5236\u8D44\u6E90\u4EE5 data URL \u8FD4\u56DE\uFF1Binclude_assets=false \u65F6\u6539\u4E3A\u5728 binary_files \u5217\u51FA\u8DEF\u5F84\u4E0E mime\u3002",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: ".live \u6587\u4EF6\u8DEF\u5F84\uFF08\u652F\u6301 ~ \u5F00\u5934\uFF09" },
        include_assets: { type: "boolean", description: "\u662F\u5426\u8FD4\u56DE\u4E8C\u8FDB\u5236\u8D44\u6E90\u7684 data URL\uFF0C\u9ED8\u8BA4 true" }
      },
      required: ["path"],
      additionalProperties: false
    },
    handler: readPackageTool
  },
  {
    name: "live_create_package",
    description: "\u521B\u5EFA\u65B0\u7684 .live \u7EC4\u4EF6\u5305\u3002files \u4E3A { \u5305\u5185\u8DEF\u5F84: \u6587\u672C\u5185\u5BB9\u6216 data URL }\uFF1Bmanifest \u53EF\u7701\u7565\uFF08\u81EA\u52A8\u751F\u6210\u9ED8\u8BA4\u6E05\u5355\uFF0C\u5165\u53E3\u9ED8\u8BA4 src/index.jsx \u6216\u9996\u4E2A .jsx/.js \u6587\u4EF6\uFF09\u3002\u6821\u9A8C\u901A\u8FC7\u624D\u5199\u76D8\uFF0C\u5931\u8D25\u65F6\u8FD4\u56DE errors \u4E14\u4E0D\u5199\u6587\u4EF6\u3002",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "\u76EE\u6807 .live \u6587\u4EF6\u8DEF\u5F84\uFF08\u53EF\u7701\u7565 .live \u540E\u7F00\uFF1B\u76F8\u5BF9\u8DEF\u5F84\u57FA\u4E8E\u5F53\u524D\u6587\u6863\u76EE\u5F55\u6216\u5E94\u7528\u6570\u636E\u76EE\u5F55\uFF1B\u7701\u7565\u65F6\u5199\u5165\u5E94\u7528\u6570\u636E\u76EE\u5F55 packages/<Name>.live\uFF09" },
        files: { type: "object", additionalProperties: { type: "string" }, description: "\u5305\u5185\u6587\u4EF6\u6620\u5C04\uFF1A\u6587\u672C\u5185\u5BB9\u6216 data URL" },
        manifest: { type: "object", description: "\u5B8C\u6574\u6216\u90E8\u5206 manifest \u5BF9\u8C61\uFF08\u4E0E files \u4E2D\u7684 manifest.json \u4E8C\u9009\u4E00\uFF09" },
        name: { type: "string", description: "\u7EC4\u4EF6\u6807\u8BC6\uFF0C\u9700\u5339\u914D ^[A-Z][A-Za-z0-9]*$\uFF08manifest \u672A\u7ED9\u51FA\u65F6\u4F7F\u7528\uFF09" },
        display_name: { type: "string", description: "\u5C55\u793A\u540D\uFF08manifest \u672A\u7ED9\u51FA\u65F6\u4F7F\u7528\uFF09" },
        version: { type: "string", description: "\u7EC4\u4EF6\u7248\u672C\uFF08manifest \u672A\u7ED9\u51FA\u65F6\u4F7F\u7528\uFF0C\u9ED8\u8BA4 1.0.0\uFF09" },
        description: { type: "string", description: "\u7EC4\u4EF6\u8BF4\u660E\uFF08manifest \u672A\u7ED9\u51FA\u65F6\u4F7F\u7528\uFF09" },
        remotes: { type: "array", items: { type: "object" }, description: "remotes \u6CE8\u518C\u8868\uFF08manifest \u672A\u7ED9\u51FA\u65F6\u4F7F\u7528\uFF09" },
        open_in_studio: { type: "boolean", description: "\u5199\u5165\u540E\u662F\u5426\u5728 Live Studio \u7A97\u53E3\u4E2D\u6253\u5F00\uFF0C\u9ED8\u8BA4 false" }
      },
      required: ["files"],
      additionalProperties: false
    },
    handler: createPackageTool
  },
  {
    name: "live_update_package",
    description: "\u66F4\u65B0\u5DF2\u6709 .live \u7EC4\u4EF6\u5305\uFF1A\u5199\u5165/\u66FF\u6362 files \u4E2D\u7684\u6587\u4EF6\uFF08\u503C\u4E3A\u6587\u672C\u6216 data URL\uFF09\u3001\u7528 remove_files \u5220\u9664\u6587\u4EF6\u3001\u7528 manifest \u6D45\u5408\u5E76\u9876\u5C42\u5B57\u6BB5\u3002\u6821\u9A8C\u901A\u8FC7\u624D\u5199\u56DE\uFF0C\u5931\u8D25\u65F6\u8FD4\u56DE errors \u4E14\u4E0D\u4FEE\u6539\u6587\u4EF6\u3002",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "\u76EE\u6807 .live \u6587\u4EF6\u8DEF\u5F84" },
        files: { type: "object", additionalProperties: { type: "string" }, description: "\u8981\u5199\u5165/\u8986\u76D6\u7684\u5305\u5185\u6587\u4EF6\uFF1B\u82E5\u542B manifest.json \u5219\u6309\u5B8C\u6574\u6E05\u5355\u66FF\u6362" },
        remove_files: { type: "array", items: { type: "string" }, description: "\u8981\u5220\u9664\u7684\u5305\u5185\u6587\u4EF6\u8DEF\u5F84\u5217\u8868" },
        manifest: { type: "object", description: "\u8981\u5408\u5E76\u5230\u73B0\u6709 manifest \u7684\u9876\u5C42\u5B57\u6BB5\uFF08\u5982 entry/props/components/styles/libs/scope\uFF09" },
        open_in_studio: { type: "boolean", description: "\u5199\u5165\u540E\u662F\u5426\u5728 Live Studio \u7A97\u53E3\u4E2D\u6253\u5F00\uFF0C\u9ED8\u8BA4 false" }
      },
      required: ["path"],
      additionalProperties: false
    },
    handler: updatePackageTool
  },
  {
    name: "live_validate_package",
    description: "\u6821\u9A8C .live \u5305\uFF08\u7ED9\u5B9A path\uFF0C\u6216\u5185\u8054 manifest + files\uFF09\uFF0C\u8FD4\u56DE ok \u4E0E errors \u5217\u8868\uFF0C\u4E0D\u5199\u6587\u4EF6\u3002",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "\u8981\u6821\u9A8C\u7684 .live \u6587\u4EF6\u8DEF\u5F84" },
        manifest: { type: "object", description: "\u5185\u8054 manifest" },
        files: { type: "object", additionalProperties: { type: "string" }, description: "\u5185\u8054\u6587\u4EF6\u6620\u5C04" }
      },
      additionalProperties: false
    },
    handler: validatePackageTool
  },
  {
    name: "live_open_in_studio",
    description: "\u5728 Live Studio \u7A97\u53E3\u4E2D\u6253\u5F00\u6307\u5B9A .live \u6587\u4EF6\uFF08\u4F1A\u66FF\u6362\u7A97\u53E3\u5F53\u524D\u6587\u6863\uFF09\u3002",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: ".live \u6587\u4EF6\u8DEF\u5F84" }
      },
      required: ["path"],
      additionalProperties: false
    },
    handler: openInStudioTool
  },
  {
    name: "live_get_active_document",
    description: "\u8BFB\u53D6 Live Studio \u5F53\u524D\u6253\u5F00/\u7F16\u8F91\u4E2D\u7684\u6587\u6863\u5185\u5BB9\uFF08\u542B\u5DF2\u540C\u6B65\u7684\u672A\u4FDD\u5B58\u4FEE\u6539\uFF09\uFF0C\u8FD4\u56DE\u89E3\u7801\u540E\u7684 manifest\u3001\u6587\u4EF6\u4E0E\u6821\u9A8C\u7ED3\u679C\u3002",
    inputSchema: {
      type: "object",
      properties: {
        include_assets: { type: "boolean", description: "\u662F\u5426\u8FD4\u56DE\u4E8C\u8FDB\u5236\u8D44\u6E90\u7684 data URL\uFF0C\u9ED8\u8BA4 true" }
      },
      additionalProperties: false
    },
    handler: getActiveDocumentTool
  }
];

// backend/mcp/standalone.ts
var APP_ID = "io.live.studio";
var DEFAULT_PORT = 4319;
var PORT_RANGE = 20;
var PROBE_TIMEOUT = 1200;
var MCP_CONFIG_FILE = "mcp.json";
var ACTIVE_DOCUMENT_FILE = "active-document.json";
var log = (message) => {
  process.stderr.write(`[live-studio-mcp] ${message}
`);
};
var getDataDir = () => {
  const override = process.env.LIVE_STUDIO_DATA_DIR;
  if (override) return override;
  const home = homedir();
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", APP_ID);
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), APP_ID);
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), APP_ID);
};
var readMcpConfig = async () => {
  try {
    const raw = await fsPromises.readFile(path.join(getDataDir(), MCP_CONFIG_FILE), "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};
var writeMcpConfig = async (patch) => {
  try {
    const dir = getDataDir();
    await fsPromises.mkdir(dir, { recursive: true });
    const existing = await readMcpConfig() || {};
    await fsPromises.writeFile(path.join(dir, MCP_CONFIG_FILE), JSON.stringify({ ...existing, ...patch, updatedAt: Date.now() }, null, 2));
  } catch (error) {
    log(`write mcp.json failed: ${error instanceof Error ? error.message : String(error)}`);
  }
};
var nodeFs = {
  readFile: async (filePath) => new Uint8Array(await fsPromises.readFile(filePath)),
  writeFile: async (filePath, bytes) => {
    await fsPromises.writeFile(filePath, bytes);
  },
  stat: async (filePath) => {
    const result = await fsPromises.stat(filePath);
    return { isDirectory: result.isDirectory(), isFile: result.isFile(), size: result.size };
  },
  makeDir: async (dirPath, recursive) => {
    await fsPromises.mkdir(dirPath, { recursive });
  },
  readDir: async (dirPath) => {
    const entries = await fsPromises.readdir(dirPath, { withFileTypes: true });
    return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }));
  }
};
var openWithSystem = (target) => new Promise((resolve, reject) => {
  let command;
  let args;
  if (process.platform === "darwin") {
    command = "open";
    args = [target];
  } else if (process.platform === "win32") {
    command = "cmd";
    args = ["/c", "start", "", target];
  } else {
    command = "xdg-open";
    args = [target];
  }
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  } catch (error) {
    reject(error);
  }
});
var isProcessAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = error.code;
    return code === "EPERM";
  }
};
var activeDocumentCache = null;
var refreshActiveDocument = async () => {
  try {
    const raw = await fsPromises.readFile(path.join(getDataDir(), ACTIVE_DOCUMENT_FILE), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || typeof parsed.content !== "string") {
      activeDocumentCache = null;
      return;
    }
    if (typeof parsed.pid === "number" && !isProcessAlive(parsed.pid)) {
      activeDocumentCache = null;
      return;
    }
    activeDocumentCache = {
      name: typeof parsed.name === "string" && parsed.name ? parsed.name : "\u672A\u547D\u540D.live",
      path: typeof parsed.path === "string" && parsed.path ? parsed.path : null,
      content: parsed.content
    };
  } catch {
    activeDocumentCache = null;
  }
};
var createLocalContext = () => ({
  fs: nodeFs,
  getDataDir: async () => getDataDir(),
  getHomeDir: () => homedir(),
  getActiveDocument: () => activeDocumentCache,
  openInStudio: (target) => openWithSystem(target),
  version: "0.2.0"
});
var tools = createTools();
var localHandler = createRpcHandler({
  token: "",
  version: "0.2.0",
  tools,
  context: createLocalContext()
});
var DISABLED_MESSAGE = "Live Studio \u672C\u5730 MCP \u670D\u52A1\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\uFF08Settings \u2192 MCP\uFF09\uFF0C\u8BF7\u6253\u5F00\u5E94\u7528\u4E2D\u7684\u5F00\u5173\u540E\u91CD\u8BD5\u3002";
var disabledResponse = (message) => {
  if (!message || typeof message !== "object" || !("id" in message)) return null;
  const id = message.id;
  if (id === void 0 || id === null) return null;
  return { jsonrpc: "2.0", id, error: { code: -32e3, message: DISABLED_MESSAGE } };
};
var handleLocal = async (text) => {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  const config = await readMcpConfig();
  if (config?.enabled === false) {
    if (Array.isArray(parsed)) {
      const responses = parsed.map(disabledResponse).filter(Boolean);
      return responses.length ? JSON.stringify(responses) : "";
    }
    const response2 = disabledResponse(parsed);
    return response2 ? JSON.stringify(response2) : "";
  }
  await refreshActiveDocument();
  if (Array.isArray(parsed)) {
    const responses = [];
    for (const item of parsed) {
      const response2 = await localHandler(item);
      if (response2) responses.push(response2);
    }
    return responses.length ? JSON.stringify(responses) : "";
  }
  const response = await localHandler(parsed);
  return response ? JSON.stringify(response) : "";
};
var postRemote = async (url, token, body, signal) => fetch(url, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    ...token ? { authorization: `Bearer ${token}` } : {}
  },
  body,
  signal
});
var probeRemote = async (url, token) => {
  try {
    const response = await postRemote(
      url,
      token,
      JSON.stringify({ jsonrpc: "2.0", id: "probe", method: "initialize", params: {} }),
      AbortSignal.timeout(PROBE_TIMEOUT)
    );
    if (!response.ok) return false;
    const payload = await response.json();
    return Boolean(payload && payload.result);
  } catch {
    return false;
  }
};
var resolveTarget = async (explicitUrl, explicitToken) => {
  const config = await readMcpConfig();
  if (config?.enabled === false) return { mode: "local" };
  const url = explicitUrl || config?.url || `http://127.0.0.1:${config?.port || DEFAULT_PORT}/mcp`;
  const token = explicitToken || config?.token || "";
  if (await probeRemote(url, token)) {
    return { mode: "remote", url, token };
  }
  return { mode: "local" };
};
var isNetworkError = (error) => {
  const message = error instanceof Error ? error.message : String(error);
  return /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket|network/i.test(message);
};
var runStdio = async (mode, explicitUrl, explicitToken) => {
  let target = null;
  if (mode === "local") {
    target = { mode: "local" };
  } else {
    target = await resolveTarget(explicitUrl, explicitToken);
    if (mode === "auto" && target.mode === "remote") {
      log(`forwarding to ${target.url}`);
    } else if (target.mode === "local") {
      log("Live Studio is not running or endpoint unreachable; running tools locally");
    }
  }
  const forward = async (text) => {
    const current = target;
    if (current && current.mode === "remote") {
      try {
        const response = await postRemote(current.url, current.token, text);
        const body = await response.text();
        if (response.ok) {
          return body;
        }
        if (body) return body;
        return JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32e3, message: `HTTP ${response.status}` } });
      } catch (error) {
        if (!isNetworkError(error)) throw error;
        log("endpoint unreachable, falling back to local tools");
        target = { mode: "local" };
      }
    }
    return handleLocal(text);
  };
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain = Promise.resolve();
  rl.on("line", (line) => {
    const text = line.trim();
    if (!text) return;
    chain = chain.then(async () => {
      const output = await forward(text);
      if (output) process.stdout.write(output.endsWith("\n") ? output : `${output}
`);
    }).catch((error) => {
      log(`handle message failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  });
  rl.on("close", () => {
    chain.finally(() => process.exit(0));
  });
};
var generateToken = () => {
  const bytes = new Uint8Array(24);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
var isPortFree = (port) => new Promise((resolve) => {
  const tester = http.createServer();
  tester.once("error", () => resolve(false));
  tester.listen(port, "127.0.0.1", () => {
    tester.close(() => resolve(true));
  });
});
var runHttp = async (requestedPort) => {
  const config = await readMcpConfig();
  if (config?.enabled === false) {
    log("MCP is disabled in Live Studio settings (Settings -> MCP); turn it on first.");
    process.exit(0);
  }
  if (config?.url && await probeRemote(config.url, config.token || "")) {
    log(`an MCP endpoint is already running at ${config.url}; exiting`);
    process.exit(0);
  }
  let token = config?.token && config.token.length >= 16 ? config.token : generateToken();
  if (!config?.token || config.token !== token) {
    await writeMcpConfig({ token, enabled: config?.enabled !== false });
  }
  const preferredPort = requestedPort || config?.port || DEFAULT_PORT;
  let port = 0;
  for (let i = 0; i < PORT_RANGE; i += 1) {
    const candidate = preferredPort + i;
    if (await isPortFree(candidate)) {
      port = candidate;
      break;
    }
  }
  if (!port) {
    log(`no free port in range ${preferredPort}-${preferredPort + PORT_RANGE - 1}`);
    process.exit(1);
  }
  const handler = createMcpHttpHandler({
    token,
    version: "0.2.0",
    tools,
    context: createLocalContext()
  });
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      Object.entries(req.headers).forEach(([key, value]) => {
        if (typeof value === "string") headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(", "));
      });
      const hasBody = req.method !== "GET" && req.method !== "HEAD";
      const request = new Request(`http://127.0.0.1${req.url || "/"}`, {
        method: req.method,
        headers,
        body: hasBody ? Buffer.concat(chunks) : void 0
      });
      await refreshActiveDocument();
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const url = `http://127.0.0.1:${port}/mcp`;
  await writeMcpConfig({ token, port, url, enabled: config?.enabled !== false, pid: process.pid });
  process.stdout.write(`Live Studio MCP HTTP server listening on ${url}
`);
  process.stdout.write(`Authorization: Bearer ${token}
`);
  const watchTimer = setInterval(async () => {
    const latest = await readMcpConfig();
    if (latest?.enabled === false) {
      clearInterval(watchTimer);
      log("MCP disabled in settings; shutting down");
      server.close();
      await writeMcpConfig({ pid: null });
      process.exit(0);
    }
  }, 1500);
};
var printHelp = () => {
  process.stdout.write(
    "Live Studio MCP (standalone)\n\nUsage:\n  node live-studio-mcp.mjs                 stdio mode (works with or without Live Studio running)\n  node live-studio-mcp.mjs --local         stdio mode, always run tools locally\n  node live-studio-mcp.mjs --http [port]   run a standalone HTTP MCP endpoint (default port 4319)\n\nOptions:\n  --url <url>     forward to a specific HTTP MCP endpoint\n  --token <token> bearer token for the endpoint\n  --local         do not forward; run tools in this process\n\nEnv:\n  LIVE_STUDIO_MCP_URL    endpoint to forward to (optional)\n  LIVE_STUDIO_MCP_TOKEN  bearer token for the endpoint (optional)\n  LIVE_STUDIO_DATA_DIR   override app data directory\n"
  );
};
var main = async () => {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const readArg = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : void 0;
  };
  if (args.includes("--http") || args.includes("serve")) {
    const httpIndex = args.indexOf("--http");
    const portArg = httpIndex >= 0 ? args[httpIndex + 1] : void 0;
    const requestedPort = portArg && /^\d+$/.test(portArg) ? Number(portArg) : void 0;
    await runHttp(requestedPort);
    return;
  }
  const explicitUrl = readArg("--url") || process.env.LIVE_STUDIO_MCP_URL;
  const explicitToken = readArg("--token") || process.env.LIVE_STUDIO_MCP_TOKEN;
  const mode = args.includes("--local") ? "local" : "auto";
  await runStdio(mode, explicitUrl, explicitToken);
};
void main().catch((error) => {
  log(`fatal: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
