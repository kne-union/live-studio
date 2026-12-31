// 提供给本地 AI Agent 的 .live 组件包编写指南（内容对应 live-package-rfc/SPEC.zh-CN.md 1.0.0）
export const LIVE_GUIDE = `# Live Component（\`.live\` 包）编写指南

Live Component 是自包含的 React 组件包：一个 ZIP 文件（扩展名 \`.live\`），根目录含 \`manifest.json\`，配合分层 JSX 源码、SCSS/CSS 样式与静态资源。Live Studio 用 SWC 在浏览器内即时编译 JSX，用 Sass 编译样式。

## 推荐工作流

1. 先用 \`live_read_package\` 查看现有包（如果是编辑任务）。
2. 用 \`live_create_package\` 创建新包，或用 \`live_update_package\` 修改已有包（只传需要变更的文件）。
3. 工具会先校验再写盘；若返回 validation.errors，按错误信息修正后重试，直到 ok=true。
4. 完成后可调用 \`live_open_in_studio\` 让 Live Studio 窗口打开该文件查看效果。

## 包内文件与编码

- 文件键为相对包根路径，MUST 用 \`/\` 分隔，MUST NOT 以 \`/\` 开头、MUST NOT 含 \`\\\`、空段、\`.\`、\`..\`。
- 文本文件（\`.jsx\`、\`.js\`、\`.scss\`、\`.css\`、\`.json\`、\`.svg\`、\`.txt\`、\`.md\`）直接传字符串。
- 图片等二进制资源（\`.png\`、\`.jpg\`、\`.jpeg\`、\`.gif\`、\`.webp\`、\`.avif\`、\`.bmp\`、\`.ico\`）传 \`data:image/...;base64,...\` 字符串。
- 静态资源 MUST NOT 写入 \`manifest.json\`，源码通过 \`assets\` 读取。
- 推荐目录：\`manifest.json\`、\`src/index.jsx\`、\`src/components/<Name>/...\`、\`src/assets/...\`、\`styles/index.scss\`。

## manifest.json

\`\`\`json
{
  "specVersion": "1.0.0",
  "name": "UserCard",
  "displayName": "用户卡片",
  "version": "1.0.0",
  "description": "展示用户基础信息",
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

- 包级字段：\`specVersion\` 固定 \`"1.0.0"\`；\`name\` MUST 匹配 \`^[A-Z][A-Za-z0-9]*$\`；\`version\` 非空 semver；\`displayName\` / \`description\` 可选；\`remotes\` 为远程容器注册表。
- 根对象同时是根组件定义，字段与子组件定义完全同构：

| 字段 | 说明 |
| --- | --- |
| \`entry\` | 本组件 JSX 表达式文件（\`.jsx\`/\`.js\`），MUST 存在于 files |
| \`scope\` | 本层远程组件注入：\`{ "FormInfo": "components-core:FormInfo" }\`（token 形如 \`remote:Module\` 或 \`remote:Module@Export\`） |
| \`libs\` | 本层工具库：\`[{ "name": "lodash", "alias": ["_"], "version": "4.17.23" }]\`；\`React\`/\`Antd\` 内置不可声明 |
| \`dependencies\` | 本层本地工具：\`{ "formatName": "src/utils/format.js" }\`，文件内容为单一表达式（如箭头函数） |
| \`components\` | 本层子组件：\`{ "Header": { ...同构组件定义... } }\`，键 MUST 匹配 \`^[A-Z][A-Za-z0-9]*$\` |
| \`styles\` | 本层注入样式列表，仅 \`.css\`/\`.scss\`，按顺序注入 |
| \`styleDependencies\` | 仅被 \`@use\`/\`@forward\`/\`@import\` 引用的 \`.scss\` partial，不单独注入，且与 \`styles\` 无交集 |
| \`props\` | \`schema\`（JSON Schema，\`type\` 必须为 \`object\`）与 \`defaults\`；\`x-live-type: "function"\` 声明函数参数（未传时注入 \`() => null\`） |

## JSX 规范（重要）

1. 每个入口/子组件/依赖文件 MUST 是**单一表达式**，不要写 \`export default\`、\`import\`、\`function\` 声明或 \`render()\` 调用。
   - 入口示例：\`<Antd.Card title={props.title}><Header name={formatName(props.title)} /></Antd.Card>\`
   - 依赖文件示例：\`name => String(name || '').trim()\`
2. 每层可用自由变量（仅本层声明）：\`React\`、\`Antd\`、\`props\`、\`PureGlobal\`、\`assets\`、本层 \`libs\` 名/alias、本层 \`scope\` 键、本层 \`dependencies\` 键、本层 \`components\` 键。
3. **层隔离**：子组件不继承父层的 scope/libs/dependencies/components，需要什么就在该层自己声明；同一层注入名不得重复、不得与内置名冲突。
4. 样式只从清单的 \`styles\`/\`styleDependencies\` 进入，JSX 中不要 import 样式；SCSS 只能引用本组件 styles ∪ styleDependencies 内的文件。
5. 使用远程组件时在 \`remotes\` 声明容器并在 \`scope\` 中引用，例如：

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

6. 静态资源通过 \`assets\` 读取：\`assets.url('src/assets/mark.svg')\`、\`assets.text('src/data/a.txt')\`、\`assets.json('src/data/items.json')\`。

## 完整示例（files 参数）

\`\`\`json
{
  "manifest": {
    "specVersion": "1.0.0",
    "name": "HelloCard",
    "displayName": "Hello Card",
    "version": "1.0.0",
    "description": "示例卡片",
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

## 常见校验错误

- \`缺少入口文件\` / \`缺少依赖文件\` / \`缺少样式文件\`：清单声明了路径但 files 里没有。
- \`注入名与内置名冲突\` / \`注入名重复\`：同一层注入名冲突（注意 libs alias 与 scope 键）。
- \`scope 引用了未声明的 remote\`：先在 \`remotes\` 中声明（\`components-core\` 可省略声明）。
- \`非法文件路径\`：路径不符合上述路径规则。
- \`styles 与 styleDependencies 重复\` / \`styleDependencies 路径无效\`：partial 必须是 \`.scss\` 且不能同时在 styles。
`;
