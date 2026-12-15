# Bowser's Litematic Viewer

A desktop viewer for (`.litematic`, `.schem`, `.schematic`, `.nbt`, `.mcstructure`) based on <https://github.com/misode/deepslate> (Rendering uses custom THREE.js renderer).

![Screenshot](screenshot.png)

## Features:

- View 3D models, search and filter (see search below), view materials list, measure, show regions, etc...
- Open files directly and also has a collapsable folder tree on the left
- Render your schematic with customizable skybox and lighting
- Resource pack support for custom models and textures, comes with vanilla + vanilla tweaks redstone improvements
- Orbit / first person flying controls 
- Shows thumbnails for litematics with previews (tested on windows)

## Limitations

- Can't render entities yet, and certain special blocks may not render properly

## Search

The search bar uses a simple DSL:
- Layers: `layer:N` or `layer:N-M` to search range, ie `layer:5`, uses current selected slice axis
- Use `layer[xyz]` to select a specific axis
- Use `||` and `&&` and parens to group logical conditions, ie `layery:0-3 && (hopper||chest)`
- Use `tag:<tag>` to filter by block tags (with autocomplete)
- Use block name or `[namespace=minecraft:]blockname` to filter by that block
- Use `!` to negate a condition, ie `!hopper` 

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K`, `Ctrl+F`, `/` | Focus search bar |
| `H` | Toggle UI visibility (hover top edge to reveal top bar) |
| `F` | Focus camera on selected block |
| `PageUp` / `]` | Next build layer |
| `PageDown` / `[` | Previous build layer |
| `M` + `]` / `M` + `PageUp` (or `Shift+]`) | Cycle layer slice mode & axis forward |
| `M` + `[` / `M` + `PageDown` (or `Shift+[`) | Cycle layer slice mode & axis backward |
| `WASD`, `Space`, `Shift`, `Ctrl`, Scroll | First-Person navigation & fly speed |
| `Esc` | Close active modal |

## Prerequisites

- **Node.js** 20+ (22 recommended) and **npm**
- For native Rust + Tauri desktop builds:
  - **Rust** toolchain installed via [rustup](https://rustup.rs/) (`rustup` / `cargo` on your `PATH`)
  - **Linux (Debian / Ubuntu)**: `build-essential`, `curl`, `pkg-config`, `libssl-dev`, `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `rpm`
  - **Windows**: Visual Studio C++ Build Tools & WebView2 Runtime

## Development & Debugging

```bash
npm install
npm run lint   # Type check frontend
npm run tauri dev  # Run the desktop app in debug mode
npm run tauri build -- --debug --no-bundle # Build the native binary without packaging (debug)
```

### Blank window on Linux (NVIDIA / WebKitGTK)

If the desktop window opens but renders black/blank and the terminal shows `Failed to create GBM buffer`, WebKitGTK's DMA-BUF renderer is incompatible with your driver. 

As a workaround the app automatically sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` on Linux when the NVIDIA driver is detected. `WEBKIT_DISABLE_COMPOSITING_MODE=1` is an alternative fallback. 

### Desktop icons

Icons are in `src-tauri/icons/`, regenerate with:

```bash
npm run tauri icon path/to/logo.png
```

### Replacing default resource packs

They are in `public/`


## Building & Packaging

```bash
# Release build for the default bundle targets configured in src-tauri/tauri.conf.json
npm run tauri build

# Or build individual Linux / Windows bundle formats
npm run tauri build -- --bundles deb
npm run tauri build -- --bundles rpm
npm run tauri build -- --bundles appimage
npm run tauri build -- --bundles nsis
```

Built artifacts are placed under `src-tauri/target/release/bundle/`.

### Linux (Debian / Ubuntu) — DEB, RPM & AppImage

Install the Debian build prerequisites, then run Tauri directly:

```bash
sudo apt-get update && sudo apt-get install -y \
  build-essential curl pkg-config libssl-dev \
  libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
  librsvg2-dev patchelf rpm

npm ci
npm run tauri build -- --bundles deb
npm run tauri build -- --bundles rpm
npm run tauri build -- --bundles appimage
```

Output bundles are placed under `src-tauri/target/release/bundle/deb/`, `rpm/`, and `appimage/`.

### Windows — Executable & NSIS Installer

Run from Git Bash on Windows (with Node.js, the Rust `*-pc-windows-msvc` toolchain, Visual Studio C++ Build Tools, and WebView2 Runtime installed):

```bash
./packaging/scripts/build-windows.sh
```

Built artifacts are placed under `src-tauri/target/release/` and `src-tauri/target/release/bundle/nsis/`. The script also builds the Explorer thumbnail provider (`src-tauri/thumbnailer`) and bundles it into the installer; a plain `npm run tauri build` produces an installer without thumbnails.

## File Associations & Explorer Thumbnails

- **Linux**: `packaging/linux/io.github.litematicviewer.desktop`, `packaging/linux/litematic-viewer-mime.xml`, and `packaging/linux/litematic-viewer.thumbnailer` register `.litematic`, `.schem`, `.schematic`, `.nbt`, and `.mcstructure` MIME types and thumbnail hooks. After manual installation, refresh desktop caches:
  ```bash
  update-mime-database ~/.local/share/mime
  update-desktop-database ~/.local/share/applications
  ```
- **Windows**: The NSIS installer registers the file types, and an Explorer thumbnail provider for `.litematic` files that shows the preview image saved by Litematica. Files without an embedded preview (`.schem`, `.nbt`, ...) keep the default icon. Alternatively, import `packaging/windows/file-associations.reg` (opt-in per-user `HKCU` registration) to add **Litematic Viewer** to Windows' **Open with** and **Default Apps** settings for all supported extensions without forcing defaults silently.
