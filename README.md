# Live Studio

基于 [tinyjs](https://tinyjs.app) 的 macOS 桌面应用，用于预览与编辑 `.live` 组件包，集成 `@kne/live-component-editor` / `@kne/live-package` / `@kne/runtime-compiler`。

## 功能

- **双运行模式**：可信模式（宿主主窗口直接挂载编辑器）与 iframe 安全模式（`sandbox="allow-scripts"`，opaque origin，剥离 `window.tiny`，仅通过白名单 `postMessage` 交换文档）
- **本地文件工作流**：新建、打开 `.live`、保存、另存为；支持双击 `.live` 文件关联（`CFBundleDocumentTypes`）
- **设置页**：默认运行模式、界面语言（中文 / English）、主题色、远程组件（`remotes` / `moduleUrls`）、工具库 `libs`（内置开关 + 自定义脚本），持久化到 `localStorage`
- **全局主题与国际化**：最外层 `PureGlobal` + `GlobalBridge` 同步 `locale` / `themeColor`，自动加载 `@kne/*` 各包自带语言包并补齐编辑器缺失文案

## 开发

```bash
npm install
tinyjs dev          # 开发模式（HMR）
npm run build       # 前端构建
tinyjs build        # 打包 macOS .app（产物 dist/Live Studio.app）
```

## 关键文件

| 文件 | 说明 |
| --- | --- |
| `tinyjs.json` | 窗口、`pageOrigin: "app"`、`.live` 文件关联、API 白名单、日志 |
| `backend/main.ts` | 文件 API、`onOpenFiles` 冷/热启动文件关联、沙箱只读静态服务 |
| `src/App.tsx` | 双模式工具栏、文档会话同步、文件打开/保存 |
| `src/preview.tsx` / `preview.html` / `src/protocol.ts` | 沙箱页与白名单 `postMessage` 协议 |
| `src/app-settings.tsx` / `src/settings-page.tsx` | PureGlobal 与设置页、`preset` 的 libs/remotes 注入 |
| `src/i18n.ts` | 各包语言包加载与缺失文案补齐 |

## 安全说明

iframe 安全模式下，`app://localhost` 静态服务会拒绝 opaque origin 加载资源，因此后端在 `127.0.0.1` 随机端口启动只读静态服务（仅服务前端 `dist`，`Access-Control-Allow-Origin: *`，带路径穿越防护），不暴露任何 tinyjs 后端能力。外部远程模块/脚本 URL 在 opaque origin 下可能受 CSP 限制，建议在可信模式下使用自定义远程组件与 libs。
