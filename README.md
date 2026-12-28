# Live Studio

面向 `.live` 组件包的桌面预览与编辑工具。像打开图片一样双击查看一个 Live 组件，需要改的时候再进入编辑模式；所有编译、渲染和文件读写都在本机完成。

## 核心亮点

### 以 `.live` 为一等公民

`.live` 不是一段塞进文本框的 JSX，而是自包含的 Live 组件包：一份清单描述入口、子组件、依赖、样式、props 声明与远程组件，配合分层源码与静态资源打包成 ZIP。Live Studio 直接按这套规范读写文件，打开即还原完整组件，保存即得到可分发的标准 `.live` 包；`.live` 文件拥有专属的闪电文件图标，双击即可关联打开。

### 查看与编辑分离

- **查看模式（默认）**：双击 `.live` 文件进入只读预览，按包内 manifest 渲染，支持内容滚动，不改动源文件
- **编辑模式**：点顶栏「编辑」进入完整编辑器，可改源码、样式、props 与包内资源，实时编译预览；点「完成」自动回读最新内容再切回查看
- 新建空包直接进入编辑模式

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

手动下载 `Live-Studio-<版本>-macos-<架构>.zip` 后，首次打开需「右键 → 打开」，或执行 `xattr -dr com.apple.quarantine "/Applications/Live Studio.app"`。当前构建为 ad-hoc 签名、未做 Apple 公证。

### Windows / Linux

从 [Releases](https://github.com/kne-union/live-studio/releases) 下载对应产物：

| 平台 | 产物 | 运行方式 | 系统依赖 |
| --- | --- | --- | --- |
| Windows | `Live-Studio-<版本>-windows-x86_64.zip` | 解压后运行 `Live Studio\live-studio.exe` | WebView2（Windows 11 已内置） |
| Linux | `Live-Studio-<版本>-linux-<架构>.tar.gz` | 解压后运行 `Live Studio/launcher` | WebKitGTK 4.1（`sudo apt install libwebkit2gtk-4.1-0`） |

### 源码运行

```bash
npm install
tinyjs dev          # 开发模式（HMR）
npm run build       # 前端构建
tinyjs build        # 打包当前平台应用
```

## 使用指南

### 打开与保存

- 双击 `.live` 文件直接以查看模式打开；也可通过顶栏「打开」选择文件
- 顶栏「编辑」进入编辑模式，「完成」回到查看模式；「保存」覆盖当前文件，「另存为」导出新包
- 编辑历史按当前文件路径保存在本机 `~/Library/Application Support/io.live.studio/history/`（每文件最多 50 条 / 8 MB），重新打开同一文件可恢复

### 设置页

| 分组 | 内容 |
| --- | --- |
| 常规 | 默认运行模式（安全模式 / 可信模式）、界面语言（中文 / English）、主题色 |
| 远程组件 | 表单式增删改；preset 默认项展示 LeapIn CDN 默认地址，可修改地址/恢复默认但不可删除；支持从剪贴板读取或粘贴 `remotes` JSON 批量导入 |
| 工具库 libs | 内置 `lodash` / `dayjs` 开关；自定义库支持 npm 包名（经可配置 CDN 模板，默认 LeapIn，可选 jsDelivr / unpkg / esm.sh）或脚本 URL，添加时即加载并注册到 `preset.libs`，`.live` 内部可直接调用 |

## 架构与关键文件

| 文件 | 职责 |
| --- | --- |
| `backend/main.ts` | 本地 `.live` 文件读写、文件对话框、冷/热启动文件关联、历史记录 5 个本机 API、沙箱只读静态服务 |
| `tinyjs.json` | tinyjs 窗口外观、API 白名单、`.live` 文件关联声明 |
| `src/App.tsx` / `App.css` | macOS 27 统一顶栏、查看/编辑会话同步、文件操作 |
| `src/preview.tsx` / `preview.html` / `src/protocol.ts` | 安全模式隔离页与白名单 `postMessage` 协议 |
| `src/history-store.ts` | 编辑器 `history` 接口适配，scope 按 `.live` 文件路径重映射，安全模式代理 |
| `src/app-settings.tsx` | 最外层 `PureGlobal`、语言/主题色同步、preset remotes / libs 注入 |
| `src/settings-page.tsx` / `.css` | 设置页表单、剪贴板 JSON 导入、CDN 模板与脚本加载状态 |
| `src/i18n.ts` | 各 `@kne/*` 包语言包加载与缺失文案补齐 |
| `assets/icon.png` / `assets/live-file.icns` | 应用图标与 `.live` 文件关联图标（石墨电光闪电） |
| `scripts/apply-file-icon.sh` | 构建后为 macOS `.app` 注入 `CFBundleTypeIconFile` 并重新 ad-hoc 签名 |
| `install.sh` | macOS 一键安装脚本（清除 `com.apple.quarantine`） |
| `.github/workflows/publish.yml` | 合并到 `master` 后按 macOS / Windows / Linux 矩阵构建并发布 Release |

## 构建与发布

PR 合并到 `master` 后，GitHub Actions 自动按三平台矩阵执行 `tinyjs build`、打包产物、汇总 Artifact 并创建对应版本 Release（附 `install.sh`）。版本号以 `package.json` 为准，构建前同步到 `tinyjs.json`；若该版本 Release 已存在则跳过构建。
