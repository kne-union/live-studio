# Live Studio

基于 [tinyjs](https://tinyjs.app) 的 macOS 桌面应用，用于预览与编辑 `.live` 组件包，集成 `@kne/live-component-editor` / `@kne/live-package` / `@kne/runtime-compiler`。

## 功能

- **默认查看模式**：打开 `.live` 文件默认进入只读预览（类似图片查看器），点「编辑」才进入完整编辑界面，完成时自动回读修改并切回查看
- **双运行模式**：默认安全模式（沙箱 iframe，`sandbox="allow-scripts"`，opaque origin，剥离 `window.tiny`，仅通过白名单 `postMessage` 交换文档）与可信模式（宿主主窗口直接挂载编辑器）
- **本地文件工作流**：新建、打开 `.live`、保存、另存为；支持双击 `.live` 文件关联（`CFBundleDocumentTypes`）
- **本机历史记录**：对接 `LiveComponentEditor` 的 `history` 自定义存储接口（`list` / `get` / `append` / `remove` / `clear`），按当前 `.live` 文件路径持久化到本机应用数据目录 `~/Library/Application Support/io.live.studio/history/`（每文件最多 50 条 / 8 MB），重新打开同一文件可恢复历史；安全模式下经白名单 `postMessage` 代理，沙箱不接触 `window.tiny`
- **设置页**：默认运行模式、界面语言（中文 / English）、主题色；远程组件与工具库 `libs` 均为表单式增删改，无需手写 JSON；启动时通过 `preset({ remotes })` 注册 LeapIn CDN 默认远程组件（`default`、`components-core` 0.7.20、`components-iconfont` 0.2.1），带「默认」标记展示其默认地址，地址可修改、可一键恢复默认，但条目不可删除或改名；添加远程组件支持从剪贴板读取或粘贴 `remotes` JSON，自动识别单条填充表单或多项批量导入；`libs` 支持按 npm 包名（经可配置 CDN 模板，默认 LeapIn CDN，可选 jsDelivr / unpkg / esm.sh）或脚本 URL 添加，添加时自动加载并注册到 `preset.libs`，`.live` 内部可直接调用；配置持久化到 `localStorage`
- **全局主题与国际化**：最外层 `PureGlobal` + `GlobalBridge` 同步 `locale` / `themeColor`，自动加载 `@kne/*` 各包自带语言包并补齐编辑器缺失文案
- **macOS 27 统一顶栏**：无边框窗口保留原生红绿灯，液态玻璃顶栏以纯图标 + 悬浮提示承载文件操作、模式切换与设置入口，状态信息收拢到底部状态条；设置页采用贴边彩色侧边栏 + 分组卡片，跟随系统深浅色

## 安装（macOS）

一行命令安装最新版（自动清除下载隔离属性，无需手动放行 Gatekeeper）：

```bash
curl -fsSL https://raw.githubusercontent.com/kne-union/live-studio/master/install.sh | sh
```

可选环境变量：`LIVE_STUDIO_VERSION=0.1.1` 指定版本、`INSTALL_DIR=~/Applications` 指定安装目录、`LIVE_STUDIO_NO_OPEN=1` 安装后不自动打开。

也可在 [Releases](https://github.com/kne-union/live-studio/releases) 手动下载 zip。当前构建为 ad-hoc 签名、未做 Apple 公证，手动下载后首次打开需「右键 → 打开」，或执行 `xattr -dr com.apple.quarantine "/Applications/Live Studio.app"`。

## 安装（Windows / Linux）

在 [Releases](https://github.com/kne-union/live-studio/releases) 下载对应产物：

- **Windows**：`Live-Studio-<版本>-windows-x86_64.zip`，解压后运行 `Live Studio\live-studio.exe`（需要 WebView2 运行时，Windows 11 已内置）
- **Linux**：`Live-Studio-<版本>-linux-<架构>.tar.gz`，解压后运行 `Live Studio/launcher`（需要 WebKitGTK 4.1，如 Ubuntu/Debian 执行 `sudo apt install libwebkit2gtk-4.1-0`）

## 开发

```bash
npm install
tinyjs dev          # 开发模式（HMR）
npm run build       # 前端构建
tinyjs build        # 打包当前平台应用（macOS: dist/Live Studio.app；Windows: dist/live-studio.exe；Linux: dist/ 便携目录）
```

## 关键文件

| 文件 | 说明 |
| --- | --- |
| `tinyjs.json` | 窗口、`pageOrigin: "app"`、`.live` 文件关联、API 白名单、日志 |
| `backend/main.ts` | 文件 API、本机历史 API（`historyList` / `historyGet` / `historyAppend` / `historyRemove` / `historyClear`）、`onOpenFiles` 冷/热启动文件关联、沙箱只读静态服务 |
| `src/App.tsx` | 双模式工具栏、文档会话同步、文件打开/保存、沙箱历史请求代理 |
| `src/history-store.ts` | 编辑器 `history` 自定义存储适配（宿主直连 tiny.api / 沙箱 postMessage 代理 / 浏览器 localStorage 降级） |
| `src/preview.tsx` / `preview.html` / `src/protocol.ts` | 沙箱页与白名单 `postMessage` 协议 |
| `src/app-settings.tsx` / `src/settings-page.tsx` | PureGlobal 与设置页、`preset` 的 libs/remotes 注入 |
| `src/i18n.ts` | 各包语言包加载与缺失文案补齐 |
| `install.sh` | macOS 一键安装脚本（下载 Release、解压、清除隔离属性、安装到 `/Applications`） |
| `.github/workflows/publish.yml` | PR 合并到 `master` 后自动构建 `.app`、打包并在 Release 发布 zip 与安装脚本 |

## 安全说明

安全模式下，`app://localhost` 静态服务会拒绝 opaque origin 加载资源，因此后端在 `127.0.0.1` 随机端口启动只读静态服务（仅服务前端 `dist`，`Access-Control-Allow-Origin: *`，带路径穿越防护），不暴露任何 tinyjs 后端能力。外部远程模块/脚本 URL 在 opaque origin 下可能受 CSP 限制，建议在可信模式下使用自定义远程组件与 libs。
