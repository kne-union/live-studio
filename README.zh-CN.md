# Live Studio

[English](./README.md) | 简体中文

面向 `.live` 组件包的桌面预览与编辑工具。像打开图片一样双击查看一个 Live 组件，需要改的时候再进入编辑模式；所有编译、渲染和文件读写都在本机完成。

## 软件截图

| 查看模式 | 编辑模式 |
| --- | --- |
| ![查看模式](./docs/screenshots/main-zh.png) | ![编辑模式](./docs/screenshots/edit-zh.png) |

| 导出菜单 | 本地 MCP 设置 |
| --- | --- |
| ![导出菜单](./docs/screenshots/export-zh.png) | ![本地 MCP 设置](./docs/screenshots/mcp-zh.png) |

## 核心亮点

### 以 `.live` 为一等公民

`.live` 不是一段塞进文本框的 JSX，而是自包含的 Live 组件包：一份清单描述入口、子组件、依赖、样式、props 声明与远程组件，配合分层源码与静态资源打包成 ZIP。Live Studio 直接按这套规范读写文件，打开即还原完整组件，保存即得到可分发的标准 `.live` 包；`.live` 文件拥有专属的闪电文件图标，双击即可关联打开。

### 查看与编辑分离

- **查看模式（默认）**：双击 `.live` 文件进入只读预览，按包内 manifest 渲染，支持内容滚动，不改动源文件
- **编辑模式**：点顶栏「编辑」进入完整编辑器，可改源码、样式、props 与包内资源，实时编译预览；点「完成」自动回读最新内容再切回查看
- 新建包内置「Live Starter」起步模板（欢迎卡片：props、子组件、CSS 样式示例，并在卡片内与包内 `README.md` 介绍 `.live` 组件的能力（不涉及代码细节），文案随界面语言中英文切换，英文界面下默认文件名为 `Untitled.live`），创建后直接进入编辑模式

### 安全模式优先

- 默认 **安全模式**：预览运行在 `sandbox="allow-scripts"` 的隔离页中（opaque origin），剥离 `window.tiny`，仅通过白名单 `postMessage` 与宿主交换文档、设置和历史记录
- **可信模式**：宿主主窗口直接挂载编辑器，适合需要完整能力的场景
- 后端只读静态服务专门供隔离页加载前端资源，不暴露任何文件与系统 API

### 本机闭环，不依赖云端

文件打开/保存/另存为、双击文件关联、编辑历史记录全部落盘本机；远程组件库和 npm 工具库可在设置页按需配置，配置持久化在本地。

### macOS 27 统一顶栏

无边框窗口保留原生红绿灯，液态玻璃顶栏以纯图标承载所有操作，状态下移到底部状态条；设置页采用贴边彩色侧边栏与居中分组卡片，跟随系统深浅色自动切换。

## 关于 `.live` 包

`.live` 是 KNE Live 体系的组件包格式（清单 + 分层源码 + 静态资源），由 `@kne/live-package` 定义并解析，与 `@kne/live-component-view` / `@kne/live-component-editor` 共用同一套运行时：

### 包结构

- **manifest**：`specVersion`、`name`、`displayName`、`version`、`description`、`remotes`，以及每个组件的 `entry`、`components`、`dependencies`、`libs`、`styles`、`styleDependencies`、`props`（JSON Schema + defaults）
- **分层源码**：入口 JSX、嵌套子组件、工具模块、SCSS/CSS 样式，按清单声明装配
- **静态资源**：包内可放 JSON、SVG、图片，源码通过 `assets` 读取
- **编码**：ZIP 打包，文件内容以 `LIVEPKG1:` 包装的 base64 传输与存储；Older 的 PlantUML 编码配置同样兼容

### 运行时能力

- SWC wasm 在浏览器内即时编译 JSX / ES2015+，`sass` 动态加载编译样式
- 默认注入 `lodash` / `dayjs`，其余工具库由 `preset({ libs })` 注册
- 远程组件通过 `preset({ remotes })` 声明注册表与地址模板，默认指向 LeapIn CDN
- 全局 `PureGlobal` 控制语言与主题色，自动加载 `@kne/*` 语言包

## 安装

### macOS

一行命令安装最新版（自动清除下载隔离属性，无需手动放行 Gatekeeper）：

```bash
curl -fsSL https://raw.githubusercontent.com/kne-union/live-studio/master/install.sh | sh
```

可选环境变量：`LIVE_STUDIO_VERSION=0.1.4` 指定版本、`INSTALL_DIR=~/Applications` 指定安装目录、`LIVE_STUDIO_NO_OPEN=1` 安装后不自动打开。

也可以手动下载安装包：

| 平台 | 产物 | 运行方式 | 系统依赖 |
| --- | --- | --- | --- |
| macOS（Apple Silicon） | [`Live-Studio-<版本>-macos-arm64.zip`](https://github.com/kne-union/live-studio/releases/latest) | 解压后将 `Live Studio.app` 拖入「应用程序」 | 无（系统自带 WebKit） |

从 [Releases](https://github.com/kne-union/live-studio/releases) 下载对应版本的 `Live-Studio-<版本>-macos-arm64.zip`；手动下载后首次打开需「右键 → 打开」，或执行 `xattr -dr com.apple.quarantine "/Applications/Live Studio.app"`。当前构建为 ad-hoc 签名、未做 Apple 公证。

### Windows / Linux

从 [Releases](https://github.com/kne-union/live-studio/releases) 下载对应产物：

| 平台 | 产物 | 运行方式 | 系统依赖 |
| --- | --- | --- | --- |
| Windows | `Live-Studio-<版本>-windows-x86_64.zip` | 解压后运行 `Live Studio\live-studio.exe` | WebView2（Windows 11 已内置） |
| Linux | `Live-Studio-<版本>-linux-<架构>.tar.gz` | 解压后运行 `Live Studio/launcher` | WebKitGTK 4.1（`sudo apt install libwebkitgtk-4.1-0`） |

### 源码运行

```bash
npm install
tinyjs dev          # 开发模式（HMR）
npm run build       # 前端构建
tinyjs build        # 打包当前平台应用
```

## 使用指南

### 快速开始

1. **新建或打开 `.live` 文件**：点顶栏「新建」生成 Live Starter 起步模板（也可以点「打开 .live」或直接双击 `.live` 文件），新建后直接进入编辑模式
2. **预览**：点「完成」回到查看模式，组件会在窗口内水平、垂直居中显示，超出窗口时自动滚动
3. **编辑**：点顶栏「编辑」进入完整编辑器——左侧是包内文件树，右侧可切换「编辑 / 分屏 / 预览」并实时编译；`⌘S` / `Ctrl+S` 保存，`⌘↵` / `Ctrl+Enter` 保存并退出编辑
4. **导出**：打开顶栏「导出」菜单选择 HTML / PDF / PNG；PNG 的宽度、高度可留空（默认按内容实际尺寸）
5. **配置**：点右上角齿轮进入设置，可修改默认运行模式、界面语言与主题色，管理远程组件、工具库，以及控制本地 MCP 服务
6. **接入 AI Agent**：在「设置 → MCP」复制 WorkBuddy / Cursor / Claude Code 配置，然后让 AI 调用 `live_get_guide` 并描述你想生成的组件

![查看模式](./docs/screenshots/main-zh.png)

### 打开与保存

- 双击 `.live` 文件直接以查看模式打开；也可通过顶栏「打开」选择文件
- 顶栏「编辑」进入编辑模式，「完成」回到查看模式；「保存」覆盖当前文件，「另存为」导出新包
- 编辑历史按当前文件路径保存在本机 `~/Library/Application Support/io.live.studio/history/`（每文件最多 50 条 / 8 MB），重新打开同一文件可恢复

### 编辑模式

![编辑模式](./docs/screenshots/edit-zh.png)

- 左侧边栏列出包内文件：`manifest.json`、入口与子组件 JSX、样式文件与 `README.md`，点击即可在编辑器中打开
- 右侧可在**编辑**（仅代码）、**分屏**（代码 + 实时预览，默认）与**预览**（仅渲染结果）之间切换，修改后自动编译刷新
- **保存**写回当前 `.live` 文件，**另存为**生成新包，**完成**回读最新内容并回到查看模式
- 编辑器工具栏提供撤销 / 重做与历史快照，重新打开同一文件可恢复之前的编辑历史

### 导出

![导出菜单](./docs/screenshots/export-zh.png)

查看模式与编辑模式顶栏都提供「导出」菜单，可把当前组件渲染结果导出为：

- **HTML**：自包含静态网页（样式全部内联），可直接打开、分享或嵌入其他页面
- **PDF**：通过隐藏导出窗口调用原生 `printToPDF` 输出矢量 PDF（页面尺寸等于内容实际宽高，无空白；macOS 为单页，Windows / Linux 自动分页），导出过程主窗口无遮罩、无闪烁；隐藏窗口不可用时回退为 PNG 嵌入的单页 PDF
- **PNG**：2 倍像素比高清图片，菜单中提供「PNG 尺寸」与「PNG 背景」设置（与 PNG 导出项放在一起）——背景默认透明，需要时可勾选「使用背景色」并选择颜色

HTML 与 PDF 始终按当前窗口布局下内容的实际宽高输出；只有 PNG 支持自定义尺寸：宽度 / 高度留空则该项自动（宽度按内容实际宽度，高度按该宽度下内容实际高度），范围 1–10000px，菜单中同时显示内容的实际尺寸。导出基于当前渲染结果的 DOM 快照（所见即所得），不依赖网络。安全模式由隔离页生成快照、经白名单消息回传宿主保存；可信模式直接在宿主生成。编辑模式导出的是当前编辑内容对应的预览。

### 设置页

![设置页](./docs/screenshots/settings-zh.png)

| 分组 | 内容 |
| --- | --- |
| 常规 | 默认运行模式（安全模式 / 可信模式）、界面语言（中文 / English；首次启动跟随系统语言，获取不到或不支持时默认英文）、主题色 |
| 远程组件 | 表单式增删改；preset 默认项展示 LeapIn CDN 默认地址，可修改地址/恢复默认但不可删除；支持从剪贴板读取或粘贴 `remotes` JSON 批量导入 |
| 工具库 libs | 内置 `lodash` / `dayjs` 开关；自定义库支持 npm 包名（经可配置 CDN 模板，默认 LeapIn，可选 jsDelivr / unpkg / esm.sh）或脚本 URL，添加时即加载并注册到 `preset.libs`，`.live` 内部可直接调用 |
| MCP | 本地 MCP 服务开关、运行状态、端点与访问令牌、HTTP / WorkBuddy / Claude Code / stdio 客户端配置片段与添加步骤 |

### 本地 MCP（AI Agent 接入）

![本地 MCP 设置](./docs/screenshots/mcp-zh.png)

Live Studio 启动时会在 `127.0.0.1` 上启动一个本地 MCP 服务（Streamable HTTP，单端点 `POST /mcp`），默认从 `4319` 端口开始寻找空闲端口（最多尝试 20 个）。服务使用持久化在应用数据目录 `mcp.json` 中的 Bearer Token 鉴权，仅接受本机来源请求，浏览器页面（非本机 Origin）一律拒绝。本地 AI Agent 客户端可通过它生成、编辑、校验并打开 `.live` 组件包。

**默认常驻与开机自启动**：MCP 服务默认开启，并由独立后台进程（`node live-studio-mcp.mjs --http`）提供，因此关闭 Live Studio 窗口或完全退出应用后仍可使用（WorkBuddy / Cursor 等 HTTP 客户端无需保持应用打开）。在 macOS 上该后台进程由 launchd（LaunchAgent）托管，而不是作为 Live Studio 的子进程运行，退出应用后 Dock 栏不会残留应用图标。应用启动/打开开关时会自动注册开机自启动：macOS 写入 `~/Library/LaunchAgents/io.live.studio.mcp.plist`（登录时由 launchd 拉起），Windows 写入启动文件夹 `live-studio-mcp.vbs`（静默无窗口），Linux 写入 `~/.config/autostart/io.live.studio.mcp.desktop`。未检测到 Node.js 时回退到应用内服务（仅应用运行时可用）。活动文档由应用写入数据目录 `active-document.json` 快照（带应用 pid），独立服务据此响应 `live_get_active_document`；应用退出后自动视为无打开文档。

「设置 → MCP」提供「启用本地 MCP 服务」开关：关闭后立即停止后台服务、移除开机自启动项，并把 `enabled: false` 持久化到 `mcp.json`，下次启动保持关闭；重新打开即恢复服务、重新注册开机自启动并复用原 Token。

在「设置 → MCP」中可查看当前端点与令牌，并一键复制以下配置：

```json
{
  "mcpServers": {
    "live-studio": {
      "url": "http://127.0.0.1:4319/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

**WorkBuddy** 可直接使用设置页复制的配置（写入 `~/.workbuddy/mcp.json`，或项目内 `.workbuddy/mcp.json`；也可在侧边栏 插件 → MCP 服务器 / 连接器 → 自定义 MCP 中粘贴，保存后点击「信任」启用）：

```json
{
  "mcpServers": {
    "live-studio": {
      "type": "streamableHttp",
      "url": "http://127.0.0.1:4319/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Claude Code 也可直接执行设置页给出的 `claude mcp add --transport http ...` 命令；仅支持 stdio 的客户端（如 Claude Desktop）使用 stdio 桥接脚本：随应用打包的源文件为 `resources/live-studio-mcp.mjs`（由 `backend/mcp/standalone.ts` 经 `npm run mcp:build` 打包生成，内嵌全部工具实现），启动时后端会把它复制到应用数据目录（macOS：`~/Library/Application Support/io.live.studio/live-studio-mcp.mjs`，Windows：`%APPDATA%\io.live.studio\live-studio-mcp.mjs`），设置页生成配置时直接填入该数据目录路径，安装后的用户无需手动准备脚本（需本机已安装 Node.js）。

stdio 桥接脚本是自包含的：Live Studio 正在运行且应用内 MCP 端点可达时，它自动把 JSON-RPC 请求转发到应用内服务（可读取当前文档、在窗口打开文件）；**应用未打开或端点不可达时，直接在本地执行全部工具**（读写、创建、校验 `.live` 包；`live_get_active_document` 返回未打开，`live_open_in_studio` 会尝试用系统关联应用打开）。因此 stdio 配置无需保持 Live Studio 打开。脚本也支持 `node live-studio-mcp.mjs --http [port]` 独立启动 HTTP 端点，供 HTTP 客户端在应用未打开时使用。若在设置页关闭了 MCP 开关，脚本会返回已关闭的错误提示。

设置页「MCP」栏目内提供「添加方法」步骤说明：

1. MCP 服务默认开启并注册开机自启动，关闭 Live Studio 窗口后仍可使用；HTTP 客户端配置无需保持应用打开
2. **WorkBuddy**：编辑 `~/.workbuddy/mcp.json`（或项目内 `.workbuddy/mcp.json`，Windows 为 `C:\Users\<用户名>\.workbuddy\mcp.json`），把「WorkBuddy」配置合并进 `mcpServers` 并保存；也可在侧边栏 插件 → MCP 服务器（连接器 → 自定义 MCP）中粘贴配置，保存后点击「信任」启用
3. **Cursor**：编辑 `~/.cursor/mcp.json`（或项目内 `.cursor/mcp.json`），粘贴 HTTP 配置并保存，再到 Cursor 设置 → MCP 中确认 `live-studio` 已启用
4. **Claude Code**：在终端运行设置页给出的 `claude mcp add --transport http ...` 命令，用 `claude mcp list` 确认连接
5. **Claude Desktop**：编辑 `~/Library/Application Support/Claude/claude_desktop_config.json`（macOS）或 `%APPDATA%\Claude\claude_desktop_config.json`（Windows），粘贴 stdio 配置并重启
6. **其他客户端**：添加 Streamable HTTP MCP 服务器（端点 + 请求头 `Authorization: Bearer <token>`）；应用未打开时可运行 `node live-studio-mcp.mjs --http` 独立启动 HTTP 端点
7. 连接成功后让 AI 调用 `live_get_guide` 获取 `.live` 包编写指南即可开始生成组件

可用工具：

| 工具 | 作用 |
| --- | --- |
| `live_get_guide` | 获取 `.live` 包编写指南（manifest 字段、JSX 规范、层隔离、remotes、示例与常见校验错误） |
| `live_list_packages` | 列出指定目录（默认当前文档目录或应用数据目录）下的 `.live` 包 |
| `live_read_package` | 解码读取包内容：manifest、文本文件、二进制资源（默认 data URL，可只列路径与 MIME）与校验结果 |
| `live_create_package` | 由文件映射创建新包，可省略 manifest 自动补全入口与名称；校验失败不写盘 |
| `live_update_package` | 局部更新已有包：覆盖/删除文件、合并 manifest 顶层字段；校验失败不改文件 |
| `live_validate_package` | 校验指定路径或直接传入的 manifest + files，不写文件 |
| `live_open_in_studio` | 在 Live Studio 窗口中打开指定 `.live` 包 |
| `live_get_active_document` | 读取 Studio 当前打开/编辑中的文档（编辑过程中防抖同步） |

## 架构与关键文件

| 文件 | 职责 |
| --- | --- |
| `backend/main.ts` | 本地 `.live` 文件读写、文件对话框、冷/热启动文件关联、历史记录 5 个本机 API、沙箱只读静态服务、启动本地 MCP 与活动文档同步 API |
| `backend/mcp/` | 本地 MCP 实现：JSON-RPC / Streamable HTTP 服务、8 个工具、`.live` 包编解码与校验（与 `@kne/live-package` 规范对齐）、编写指南、`standalone.ts` 独立入口（本地执行 + 可选 HTTP 服务） |
| `resources/live-studio-mcp.mjs` | 由 `backend/mcp/standalone.ts` 打包生成的单文件脚本（`npm run mcp:build`），作为 stdio 桥接/本地执行入口，启动时复制到应用数据目录 |
| `tinyjs.json` | tinyjs 窗口外观、API 白名单、`.live` 文件关联声明 |
| `src/App.tsx` / `App.css` | macOS 27 统一顶栏、查看/编辑会话同步、文件操作、导出菜单 |
| `src/exporter.ts` | 导出实现：自包含 HTML 快照、html-to-image 高清 PNG、隐藏窗口 printToPDF 矢量 PDF（jspdf 回退） |
| `src/export-window.ts` / `export.html` | 隐藏导出窗口：按内容实际尺寸创建，渲染导出 HTML 后调用原生 printToPDF（无空白、无闪烁） |
| `src/preview.tsx` / `preview.html` / `src/protocol.ts` | 安全模式隔离页与白名单 `postMessage` 协议 |
| `src/history-store.ts` | 编辑器 `history` 接口适配，scope 按 `.live` 文件路径重映射，安全模式代理 |
| `src/app-settings.tsx` | 最外层 `PureGlobal`、语言/主题色同步、preset remotes / libs 注入 |
| `src/starter-package.ts` | 新建文件的起步模板（`StarterCard`：入口 JSX、`Chip` 子组件、`src/styles/index.css`、props 定义、`README.md` 功能说明） |
| `src/settings-page.tsx` / `.css` | 设置页表单、剪贴板 JSON 导入、CDN 模板与脚本加载状态、MCP 配置页 |
| `src/i18n.ts` | 各 `@kne/*` 包语言包加载与缺失文案补齐 |
| `assets/icon.png` / `assets/live-file.icns` | 应用图标与 `.live` 文件关联图标（石墨电光闪电） |
| `scripts/apply-file-icon.sh` | 构建后为 macOS `.app` 注入 `CFBundleTypeIconFile` 并重新 ad-hoc 签名 |
| `install.sh` | macOS 一键安装脚本（清除 `com.apple.quarantine`） |
| `.github/workflows/publish.yml` | 合并到 `master` 后按 macOS / Windows / Linux 矩阵构建并发布 Release |

## 构建与发布

PR 合并到 `master` 后，GitHub Actions 自动按三平台矩阵执行 `tinyjs build`、打包产物、汇总 Artifact 并创建对应版本 Release（附 `install.sh`）。版本号以 `package.json` 为准，构建前同步到 `tinyjs.json`；若该版本 Release 已存在则跳过构建。
