# Live Studio

English | [简体中文](./README.zh-CN.md)

A desktop preview and editing tool for `.live` component packages. Double-click to view a Live component like an image, and enter edit mode when you need to make changes; all compilation, rendering, and file I/O happen locally.

## Screenshots

| View mode | Edit mode |
| --- | --- |
| ![View mode](./docs/screenshots/main-en.png) | ![Edit mode](./docs/screenshots/edit-en.png) |

| Export menu | Local MCP settings |
| --- | --- |
| ![Export menu](./docs/screenshots/export-en.png) | ![Local MCP settings](./docs/screenshots/mcp-en.png) |

## Highlights

### `.live` as a first-class citizen

A `.live` file is not JSX stuffed into a text box, but a self-contained Live component package: a manifest describing entry points, sub-components, dependencies, styles, props declarations, and remote components, together with layered source code and static assets packed into a ZIP. Live Studio reads and writes files directly according to this specification: opening restores the complete component, and saving produces a distributable standard `.live` package. `.live` files have a dedicated lightning file icon and can be associated for double-click opening.

### View and edit separated

- **View mode (default)**: double-clicking a `.live` file opens a read-only preview rendered from the package manifest, supports content scrolling, and never modifies the source file
- **Edit mode**: click "Edit" in the top bar to enter the full editor where you can change source code, styles, props, and package assets with live compile preview; click "Done" to read back the latest content and return to view mode
- New packages include a built-in "Live Starter" template (a welcome card with props, sub-component, and CSS style examples, plus an in-card and in-package `README.md` introducing `.live` capabilities without code details; the copy follows the UI language in Chinese/English, and the default file name is `Untitled.live` in English UI), and enter edit mode right after creation

### Security mode first

- **Security mode (default)**: the preview runs in an isolated page with `sandbox="allow-scripts"` (opaque origin), with `window.tiny` stripped; it exchanges documents, settings, and history with the host only through whitelisted `postMessage` messages
- **Trusted mode**: the host main window mounts the editor directly, suitable for scenarios requiring full capabilities
- The backend serves read-only static resources exclusively for the isolated page, exposing no file or system APIs

### Local-first, no cloud dependency

Opening/saving/saving as files, double-click file association, and edit history are all stored locally; remote component libraries and npm tool libraries can be configured on demand in Settings and persisted locally.

### macOS 27 unified top bar

The frameless window keeps the native traffic lights; the liquid glass top bar hosts all actions as icon-only buttons, with status moved to a bottom status bar; the Settings page uses an edge-to-edge colored sidebar with centered grouped cards, following the system light/dark appearance automatically.

## About the `.live` package

`.live` is the component package format of the KNE Live ecosystem (manifest + layered source + static assets), defined and parsed by `@kne/live-package`, sharing the same runtime with `@kne/live-component-view` / `@kne/live-component-editor`:

### Package structure

- **manifest**: `specVersion`, `name`, `displayName`, `version`, `description`, `remotes`, and per-component `entry`, `components`, `dependencies`, `libs`, `styles`, `styleDependencies`, `props` (JSON Schema + defaults)
- **Layered source**: entry JSX, nested sub-components, utility modules, SCSS/CSS styles, assembled according to the manifest
- **Static assets**: JSON, SVG, and images can be placed in the package and read by source via `assets`
- **Encoding**: packed as ZIP; file contents are stored as base64 wrapped with `LIVEPKG1:`; older PlantUML encoding configs remain compatible

### Runtime capabilities

- SWC wasm compiles JSX / ES2015+ in the browser on the fly; `sass` is dynamically loaded to compile styles
- `lodash` / `dayjs` are injected by default; other tool libraries are registered via `preset({ libs })`
- Remote components are declared through `preset({ remotes })` with registry and URL templates, defaulting to LeapIn CDN
- Global `PureGlobal` controls language and theme color, loading `@kne/*` language packs automatically

## Installation

### macOS

Install the latest version with one command (automatically clears the download quarantine attribute, no manual Gatekeeper approval needed):

```bash
curl -fsSL https://raw.githubusercontent.com/kne-union/live-studio/master/install.sh | sh
```

Optional environment variables: `LIVE_STUDIO_VERSION=0.1.4` to pin a version, `INSTALL_DIR=~/Applications` to set the install directory, `LIVE_STUDIO_NO_OPEN=1` to skip auto-opening after install.

Or download the installer manually:

| Platform | Artifact | How to run | System dependency |
| --- | --- | --- | --- |
| macOS (Apple Silicon) | [`Live-Studio-<version>-macos-arm64.zip`](https://github.com/kne-union/live-studio/releases/latest) | Unzip and drag `Live Studio.app` into Applications | None (system WebKit) |

Download `Live-Studio-<version>-macos-arm64.zip` for the matching version from [Releases](https://github.com/kne-union/live-studio/releases); if downloaded manually, the first launch requires "Right-click → Open", or run `xattr -dr com.apple.quarantine "/Applications/Live Studio.app"`. The current build is ad-hoc signed and not notarized by Apple.

### Windows / Linux

Download the matching artifact from [Releases](https://github.com/kne-union/live-studio/releases):

| Platform | Artifact | How to run | System dependency |
| --- | --- | --- | --- |
| Windows | `Live-Studio-<version>-windows-x86_64.zip` | Unzip and run `Live Studio\live-studio.exe` | WebView2 (built into Windows 11) |
| Linux | `Live-Studio-<version>-linux-<arch>.tar.gz` | Unzip and run `Live Studio/launcher` | WebKitGTK 4.1 (`sudo apt install libwebkitgtk-4.1-0`) |

### Run from source

```bash
npm install
tinyjs dev          # dev mode (HMR)
npm run build       # frontend build
tinyjs build        # package the app for the current platform
```

## Usage

### Quick start

1. **Create or open a `.live` file** — click "New" in the top bar to create a Live Starter package (or "Open .live", or double-click a `.live` file). New packages open in edit mode.
2. **Preview** — click "Done" to return to view mode. The component is centered horizontally and vertically in the window, and scrolls when it is larger than the window.
3. **Edit** — click "Edit" to open the full editor: the package file tree on the left and Editor / Split / Preview tabs on the right with live compilation; save with `⌘S` / `Ctrl+S`, finish with `⌘↵` / `Ctrl+Enter`.
4. **Export** — open the "Export" menu in the top bar and choose HTML / PDF / PNG; PNG width and height are optional (leave empty for the actual content size).
5. **Configure** — open Settings (gear icon) to change the default run mode, UI language and theme color, manage remote components and tool libraries, and control the local MCP server.
6. **Connect an AI agent** — in Settings → MCP, copy the configuration for WorkBuddy / Cursor / Claude Code, then ask the agent to call `live_get_guide` and describe the component you want.

![View mode](./docs/screenshots/main-en.png)

### Open and save

- Double-clicking a `.live` file opens it in view mode; you can also choose a file via "Open" in the top bar
- "Edit" enters edit mode, "Done" returns to view mode; "Save" overwrites the current file, "Save As" exports a new package
- Edit history is stored per file path under `~/Library/Application Support/io.live.studio/history/` (up to 50 entries / 8 MB per file) and restored when the same file is reopened

### Edit mode

![Edit mode](./docs/screenshots/edit-en.png)

- The left sidebar lists the package files: `manifest.json`, entry and sub-component JSX, style files and `README.md`; click a file to open it in the editor.
- The right side switches between **Editor** (code only), **Split** (code + live preview, default) and **Preview** (rendered result only); edits compile and refresh the preview automatically.
- **Save** writes back to the current `.live` file, **Save As** creates a new package, and **Done** reads back the latest content and returns to view mode.
- The editor toolbar provides undo / redo and history snapshots; the same file's edit history is restored when it is reopened.

### Export

![Export menu](./docs/screenshots/export-en.png)

Both view mode and edit mode provide an "Export" menu in the top bar to export the current component rendering as:

- **HTML**: a self-contained static page (all styles inlined) that can be opened, shared, or embedded directly
- **PDF**: a vector PDF produced via native `printToPDF` from a hidden export window (page size equals the actual content width/height, no blank space; single page on macOS, automatic pagination on Windows / Linux), with no overlay or flicker in the main window; falls back to a single-page PDF embedding a PNG when the hidden window is unavailable
- **PNG**: 2x pixel ratio high-resolution image; the menu includes a "PNG size" section and a "PNG background" section (grouped with the PNG item) — the background is transparent by default, and you can enable "Fill background" and pick a color if needed

HTML and PDF always output at the actual content width/height under the current window layout; only PNG supports custom size: leave width/height empty for auto (width = actual content width, height = actual content height at that width), range 1–10000px, and the menu also shows the actual content size. Export is based on a DOM snapshot of the current rendering (WYSIWYG) and requires no network. In security mode the isolated page generates the snapshot and sends it back to the host through whitelisted messages for saving; in trusted mode it is generated directly in the host. Exporting in edit mode exports the preview of the current editing content.

### Settings

![Settings](./docs/screenshots/settings-en.png)

| Group | Contents |
| --- | --- |
| General | Default run mode (Security / Trusted), UI language (中文 / English; follows the system language on first launch and defaults to English when the system language is unavailable or unsupported), theme color |
| Remote components | Form-based add/edit/delete; the preset default entry shows the LeapIn CDN default address and can be edited/restored but not deleted; supports batch import of `remotes` JSON from the clipboard |
| Tool libraries | Built-in `lodash` / `dayjs` toggles; custom libraries accept an npm package name (via a configurable CDN template, LeapIn by default, with jsDelivr / unpkg / esm.sh options) or a script URL, loaded and registered into `preset.libs` immediately on add, callable directly inside `.live` |
| MCP | Local MCP service toggle, running status, endpoint and access token, HTTP / WorkBuddy / Claude Code / stdio client configuration snippets and setup steps |

### Local MCP (AI agent access)

![Local MCP settings](./docs/screenshots/mcp-en.png)

On startup, Live Studio launches a local MCP service on `127.0.0.1` (Streamable HTTP, single endpoint `POST /mcp`), starting from port `4319` and looking for a free port (up to 20 attempts). The service authenticates with a Bearer Token persisted in `mcp.json` in the app data directory, accepts only local-origin requests, and rejects browser pages (non-local Origin). Local AI agent clients can use it to generate, edit, validate, and open `.live` component packages.

**Always-on and auto-start**: The MCP service is enabled by default and served by a standalone background process (`node live-studio-mcp.mjs --http`), so it remains available after closing the Live Studio window or quitting the app entirely (HTTP clients such as WorkBuddy / Cursor don't need to keep the app open). On macOS the background process is hosted by launchd (LaunchAgent) rather than spawned as a child of Live Studio, so no app icon lingers in the Dock after quitting. Auto-start is registered on app launch or when the toggle is enabled: macOS writes `~/Library/LaunchAgents/io.live.studio.mcp.plist` (launched by launchd at login), Windows writes `live-studio-mcp.vbs` to the Startup folder (silent, no window), and Linux writes `~/.config/autostart/io.live.studio.mcp.desktop`. If Node.js is not detected, it falls back to the in-app service (only available while the app runs). The active document is written by the app to an `active-document.json` snapshot in the data directory (with the app pid), which the standalone service uses to answer `live_get_active_document`; after the app exits it is treated as no open document.

"Settings → MCP" provides an "Enable local MCP service" toggle: turning it off immediately stops the background service, removes the auto-start entry, and persists `enabled: false` to `mcp.json` so it stays off on next launch; turning it back on restores the service, re-registers auto-start, and reuses the existing token.

In "Settings → MCP" you can view the current endpoint and token and copy the following configurations with one click:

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

**WorkBuddy** can use the configuration copied from Settings directly (write to `~/.workbuddy/mcp.json` or the project's `.workbuddy/mcp.json`; or paste it in the sidebar Plugins → MCP Servers / Connectors → Custom MCP, save, and click "Trust" to enable):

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

Claude Code can also run the `claude mcp add --transport http ...` command shown in Settings; clients that only support stdio (such as Claude Desktop) use the stdio bridge script: the source bundled with the app is `resources/live-studio-mcp.mjs` (generated from `backend/mcp/standalone.ts` via `npm run mcp:build`, with all tool implementations embedded), and the backend copies it to the app data directory on startup (macOS: `~/Library/Application Support/io.live.studio/live-studio-mcp.mjs`, Windows: `%APPDATA%\io.live.studio\live-studio-mcp.mjs`). Settings fills in that data-directory path when generating the configuration, so installed users don't need to prepare the script manually (Node.js is required on the machine).

The stdio bridge script is self-contained: when Live Studio is running and the in-app MCP endpoint is reachable, it automatically forwards JSON-RPC requests to the in-app service (can read the current document and open files in the window); **when the app is not open or the endpoint is unreachable, it executes all tools locally** (read/write, create, validate `.live` packages; `live_get_active_document` reports no open document, and `live_open_in_studio` attempts to open with the system-associated app). So the stdio configuration doesn't require Live Studio to stay open. The script also supports `node live-studio-mcp.mjs --http [port]` to start a standalone HTTP endpoint for HTTP clients when the app is not open. If the MCP toggle is turned off in Settings, the script returns a disabled error.

The "MCP" section in Settings provides "How to add" steps:

1. The MCP service is enabled by default and registers auto-start, so it remains available after closing the Live Studio window; HTTP client configurations don't need the app open
2. **WorkBuddy**: edit `~/.workbuddy/mcp.json` (or the project's `.workbuddy/mcp.json`; on Windows `C:\Users\<user>\.workbuddy\mcp.json`), merge the "WorkBuddy" configuration into `mcpServers` and save; or paste it in the sidebar Plugins → MCP Servers (Connectors → Custom MCP), save, and click "Trust" to enable
3. **Cursor**: edit `~/.cursor/mcp.json` (or the project's `.cursor/mcp.json`), paste the HTTP configuration and save, then confirm `live-studio` is enabled in Cursor Settings → MCP
4. **Claude Code**: run the `claude mcp add --transport http ...` command shown in Settings in a terminal, and verify with `claude mcp list`
5. **Claude Desktop**: edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows), paste the stdio configuration and restart
6. **Other clients**: add a Streamable HTTP MCP server (endpoint + header `Authorization: Bearer <token>`); when the app is not open, run `node live-studio-mcp.mjs --http` to start a standalone HTTP endpoint
7. Once connected, ask the AI to call `live_get_guide` to get the `.live` package authoring guide and start generating components

Available tools:

| Tool | Description |
| --- | --- |
| `live_get_guide` | Get the `.live` package authoring guide (manifest fields, JSX conventions, layer isolation, remotes, examples, and common validation errors) |
| `live_list_packages` | List `.live` packages under a directory (defaults to the current document directory or the app data directory) |
| `live_read_package` | Decode and read package contents: manifest, text files, binary assets (data URL by default, or paths and MIME only) and validation results |
| `live_create_package` | Create a new package from a file map; manifest can be omitted to auto-fill entry and name; nothing is written if validation fails |
| `live_update_package` | Partially update an existing package: overwrite/delete files, merge top-level manifest fields; files are unchanged if validation fails |
| `live_validate_package` | Validate a path or directly supplied manifest + files without writing |
| `live_open_in_studio` | Open the specified `.live` package in the Live Studio window |
| `live_get_active_document` | Read the document currently open/being edited in Studio (debounced sync while editing) |

## Architecture and key files

| File | Responsibility |
| --- | --- |
| `backend/main.ts` | Local `.live` file I/O, file dialogs, cold/warm-start file association, 5 local history APIs, sandbox read-only static server, local MCP startup and active document sync APIs |
| `backend/mcp/` | Local MCP implementation: JSON-RPC / Streamable HTTP server, 8 tools, `.live` package codec and validation (aligned with `@kne/live-package`), authoring guide, `standalone.ts` standalone entry (local execution + optional HTTP server) |
| `resources/live-studio-mcp.mjs` | Single-file script built from `backend/mcp/standalone.ts` (`npm run mcp:build`), used as the stdio bridge / local execution entry and copied to the app data directory on startup |
| `tinyjs.json` | tinyjs window appearance, API whitelist, `.live` file association declaration |
| `src/App.tsx` / `App.css` | macOS 27 unified top bar, view/edit session sync, file operations, export menu |
| `src/exporter.ts` | Export implementation: self-contained HTML snapshot, html-to-image high-res PNG, hidden-window printToPDF vector PDF (jspdf fallback) |
| `src/export-window.ts` / `export.html` | Hidden export window: created at actual content size, renders export HTML then calls native printToPDF (no blank space, no flicker) |
| `src/preview.tsx` / `preview.html` / `src/protocol.ts` | Security-mode isolated page and whitelisted `postMessage` protocol |
| `src/history-store.ts` | Editor `history` interface adapter, scope remapped by `.live` file path, security-mode proxy |
| `src/app-settings.tsx` | Outermost `PureGlobal`, language/theme color sync, preset remotes / libs injection |
| `src/starter-package.ts` | Starter template for new files (`StarterCard`: entry JSX, `Chip` sub-component, `src/styles/index.css`, props definition, `README.md` feature description) |
| `src/settings-page.tsx` / `.css` | Settings form, clipboard JSON import, CDN template and script load status, MCP configuration page |
| `src/i18n.ts` | `@kne/*` language pack loading and missing-copy fallback |
| `assets/icon.png` / `assets/live-file.icns` | App icon and `.live` file association icon (graphite electric lightning) |
| `scripts/apply-file-icon.sh` | Injects `CFBundleTypeIconFile` into the macOS `.app` after build and re-signs ad-hoc |
| `install.sh` | macOS one-line install script (clears `com.apple.quarantine`) |
| `.github/workflows/publish.yml` | After merge to `master`, builds and releases across macOS / Windows / Linux matrix |

## Build and release

After a PR is merged into `master`, GitHub Actions automatically runs `tinyjs build` across the three-platform matrix, packages artifacts, aggregates them, and creates a Release for the version (with `install.sh`). The version comes from `package.json` and is synced to `tinyjs.json` before build; if a Release for that version already exists, the build is skipped.
