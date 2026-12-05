# CNC Blog Mobile (Lynx)

Cross-platform mobile client for **CNC Blog**, built with **[Lynx](https://lynxjs.org)** (**ReactLynx + Rspeedy + TypeScript + SCSS**) sharing the dark (`#090d1f`) & light (`#ffffff`) visual design, `en` / `vi` / `ja` i18n, and feature domain of `cnc-blog-frontend`, connected to the CNC Blog Rust API (`cnc-blog-backend`).

## Architecture

- **UI Framework**: ReactLynx (`@lynx-js/react`) using native Lynx intrinsic elements (`<view>`, `<text>`, `<scroll-view>`, `<image>`, `<input>`, `<textarea>`) with `bindtap` / `bindinput`.
- **Bundler**: Rspeedy (`@lynx-js/rspeedy`) emitting dual production bundles in one build:
  - `dist/main.lynx.bundle` — native Lynx runtime bundle (Android / iOS / HarmonyOS via Lynx Explorer)
  - `dist/main.web.bundle` — Lynx Web Platform bundle mounted inside `<lynx-view>`
- **Styling**: SCSS (`@rsbuild/plugin-sass`) with CSS custom properties mirroring `cnc-blog-frontend/src/styles/_variable.scss` (`--color-01`..`--color-14`, dark `#090d1f` and light `#ffffff` themes).
- **Web Preview Host**: Standalone Rsbuild + React 19 shell in `web-preview/` using `@lynx-js/web-core/client` and `@lynx-js/web-core/plugins/scroll-view-mouse-drag`, serving `dist/main.web.bundle` on `http://localhost:3002` with dev proxy to `http://localhost:3001`.
- **Testing**: Vitest + `@lynx-js/react/testing-library` + `@testing-library/jest-dom`.

### Directory Layout

```text
cnc-blog-mobile/
├── lynx.config.ts                # Rspeedy dual-target (lynx + web) config
├── rsbuild.web-preview.config.ts # Web preview host config (port 3002, proxy -> :3001)
├── vitest.config.ts              # Vitest + ReactLynx Testing Library config
├── src/
│   ├── index.tsx                 # ReactLynx root entry
│   ├── App.tsx                   # AppProvider, HeaderBar, route switch, BottomTabBar
│   ├── api/client.ts             # Typed fetch client (auto Web proxy / Android / iOS URL)
│   ├── store/AppContext.tsx      # Theme, locale, auth session, navigation stack
│   ├── i18n/ & locales/          # EN / VI / JA translations
│   ├── styles/                   # _tokens.scss & app.scss
│   ├── types/models.ts           # Post, Auth, Profile, Health, About, Route types
│   ├── components/               # HeaderBar, BottomTabBar, PostCard, CategoryTag,
│   │                             # HtmlRichContent, LynxInput
│   ├── screens/                  # Home, PostDetail, Auth/Profile, NewPost & About
│   └── __tests__/                # Vitest unit & component tests
└── web-preview/                  # Browser preview host mounting <lynx-view>
```

## Getting Started

> **Windows PowerShell note**: If ExecutionPolicy blocks `.ps1` shims, prefix commands with `cmd /c` (e.g., `cmd /c npm run build`).

### 1. Install Dependencies

```bash
npm install
```

### 2. Start the Rust Backend API

Ensure `cnc-blog-backend` (Rust API) is running on `http://localhost:3001`.

API base URL resolution in `src/api/client.ts`:
- **Web Preview (`http://localhost:3002`)**: relative `''` URL proxied by Rsbuild to `http://localhost:3001` (`/api`, `/auth`, `/images`, `/health`) — zero CORS issues.
- **Android Emulator**: `http://10.0.2.2:3001`
- **iOS Simulator / Default**: `http://localhost:3001`
- **Custom override**: set `PUBLIC_API_URL` at build time or call `setApiBaseUrl(...)`.

### 3. Run in Lynx Explorer (Native Dev)

```bash
npm run dev
```

Scan the QR code printed by Rspeedy using **Lynx Explorer** on Android or iOS.

### 4. Build Native & Web Bundles

```bash
npm run build
```

Produces both `dist/main.lynx.bundle` and `dist/main.web.bundle`.

### 5. Run Web Preview (Desktop Browser)

Build the Lynx bundles once (`npm run build`), then start the Web Preview host on **`http://localhost:3002`**:

```bash
npm run preview:web
```

Includes a `390×844` Mobile Frame / Full Screen toggle, live bundle status badge, reload control, and automatic API proxy to `http://localhost:3001`.

### 6. Typecheck & Run Tests

```bash
npm run typecheck
npm test
```
