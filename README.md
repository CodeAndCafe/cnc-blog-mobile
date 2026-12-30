# Code & Cafe Mobile (Lynx + Android APK)

Cross-platform mobile client for **Code & Cafe** (`codeandcafe.com`), built with **[Lynx](https://lynxjs.org)** (**ReactLynx + Rspeedy + TypeScript + SCSS**) and packaged as a signed production **Android APK** (`com.codeandcafe.blog`) connecting directly to **`https://api.codeandcafe.com`**.

## Architecture

- **UI Framework**: ReactLynx (`@lynx-js/react`) with dark (`#090d1f`) and light (`#ffffff`) themes and `en` / `vi` / `ja` i18n.
- **Dual Lynx Bundler**: Rspeedy (`@lynx-js/rspeedy`) emits:
  - `dist/main.lynx.bundle` - native Lynx Explorer bundle
  - `dist/main.web.bundle` - Lynx Web Platform bundle executed inside `<lynx-view>`
- **Production Android APK Host (`android/` + `android-web-shell/`)**:
  - Native Kotlin/Gradle Android app (`com.codeandcafe.blog`, `minSdk 26`, `targetSdk 35`, `compileSdk 35`, AGP `8.7.3`, Gradle `8.11.1`, Kotlin `2.0.21`).
  - Hosts `AndroidX WebView` with a custom `MimeAwareAssetsPathHandler` + `WebViewAssetLoader` mounted at **`https://codeandcafe.com/_mobile/`** serving `index.html`, `main.web.bundle`, JS, CSS, and `.wasm` 100% offline from `android/app/src/main/assets/mobile/`.
  - All API requests (`fetch` & `EventSource` SSE) hit `https://api.codeandcafe.com` with `Origin: https://codeandcafe.com` (permitted by live CORS).
  - Rauthy SSO (`https://api.codeandcafe.com/auth/rauthy`) runs in a dedicated in-app auth `WebView` dialog with cookie support, intercepts `https://codeandcafe.com/auth/sso-callback`, stores session tokens in **Android Keystore (`AES/GCM/NoPadding`) + `SharedPreferences`**, and dispatches the session back into `<lynx-view>`.
- **Desktop Web Preview (`web-preview/`)**: Standalone Rsbuild + React 19 browser preview on `http://localhost:3002` with dev proxy to `http://localhost:3001`.

### Directory Layout

```text
cnc-blog-mobile/
├── lynx.config.ts                  # Rspeedy dual-target (lynx + web) config
├── rsbuild.web-preview.config.ts   # Desktop web preview host (port 3002)
├── rsbuild.android-web.config.ts   # Zero-chrome Android web shell build (/_mobile/)
├── vitest.config.ts                # Vitest + ReactLynx Testing Library config
├── src/                            # ReactLynx app source (API, store, screens, components, i18n)
├── web-preview/                    # Browser preview host mounting <lynx-view>
├── android-web-shell/              # Production fullscreen WebView shell mounting <lynx-view>
├── android/                        # Native Kotlin/Gradle Android project + adaptive launcher icons
└── scripts/
    ├── generate-android-icons.py   # Deterministic Code & Cafe adaptive launcher icons
    ├── sync-android-assets.mjs     # Mirrors dist-android-web/ -> android/app/src/main/assets/mobile/
    └── verify-apk.sh               # Automated release APK verification (aapt2, zipalign, apksigner, leak audit)
```

## Development

> **Windows PowerShell note**: If ExecutionPolicy blocks `.ps1` shims, prefix npm commands with `cmd /c` (e.g., `cmd /c npm run build`) and chain commands with `;`.

### 1. Install Dependencies

```bash
npm install
```

### 2. Local Development & Preview

```bash
# Typecheck app + web-preview + android-web-shell
npm run typecheck

# Run Vitest unit & component suite
npm test

# Build dev Lynx bundles and start Desktop Web Preview (http://localhost:3002 -> proxy :3001)
npm run build
npm run preview:web

# Or run live QR dev server for Lynx Explorer
npm run dev
```

### 3. Regenerate Adaptive Launcher Icons

Requires Python 3 + Pillow (`PIL`) and reads canonical artwork from `../cnc-blog-frontend/public/brand/`:

```bash
npm run icons:android
```

## Building a Signed Production Android Release APK

### Step 1: Build Production Web Bundle & Sync Offline Android Assets

```bash
npm run build:release
npm run build:android-web
npm run sync:android-assets
```

### Step 2: Prepare a Release Signing Keystore (Outside Git!)

**Never commit `.p12`, `.jks`, `.keystore`, `keystore.properties`, passwords, or `.apk` binaries to git.**
Store your PKCS12 keystore outside the repository (for example `~/.secrets/cnc-blog/codeandcafe-release.p12`):

```bash
keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore /path/outside/repo/codeandcafe-release.p12 \
  -alias codeandcafe-release \
  -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 10000 \
  -dname "CN=Code and Cafe, O=Code and Cafe, C=VN"
```

### Step 3: Compile & Sign Release APK via Docker (Android SDK 35 / JDK 21)

```bash
docker run --rm \
  -v "$(pwd)/android:/work" \
  -v "cnc_android_gradle_cache:/root/.gradle" \
  -v "/path/outside/repo:/secrets:ro" \
  -e ANDROID_KEYSTORE_PATH=/secrets/codeandcafe-release.p12 \
  -e ANDROID_KEY_ALIAS=codeandcafe-release \
  -e ANDROID_KEYSTORE_PASSWORD="$KEYSTORE_PASSWORD" \
  -e ANDROID_KEY_PASSWORD="$KEYSTORE_PASSWORD" \
  -w /work \
  ghcr.io/cirruslabs/android-sdk:35 \
  ./gradlew --no-daemon clean testReleaseUnitTest assembleRelease
```

The signed release APK is emitted at:
`android/app/build/outputs/apk/release/app-release.apk`

### Step 4: Verify the Release APK

```bash
docker run --rm \
  -v "$(pwd)/android:/work:ro" \
  -v "$(pwd)/scripts:/scripts:ro" \
  ghcr.io/cirruslabs/android-sdk:35 \
  bash /scripts/verify-apk.sh /work/app/build/outputs/apk/release/app-release.apk
```

The verification gate enforces:
- `aapt2 dump badging` (`com.codeandcafe.blog`, `Code & Cafe`, `minSdk 26`, `targetSdk 35`, non-debuggable, permissions, adaptive icons)
- `zipalign -c -p 4`
- `apksigner verify --verbose --print-certs --min-sdk-version 26` (v1 + v2 + v3 schemes, 1 non-debug signer)
- Offline assets (`index.html`, `main.web.bundle`, `.wasm`, `.js`) and `https://api.codeandcafe.com` wiring with zero localhost/emulator URL, host-path, or secret leaks.

### Step 5: Publish Signed APK & `latest.json` to SeaweedFS S3

`scripts/publish-s3-release.mjs` uses zero external dependencies (path-style AWS SigV4 with `User-Agent` excluded from `SignedHeaders` for Cloudflare WAF compatibility) and **auto-loads credentials from `~/.secrets/s3-release.env`** (or `S3_ENV_FILE`) when `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` are not set in env vars:

```bash
# Dry-run: generate release/latest.json locally
npm run release:s3 -- --dry-run

# Live publish to bucket `cnc-blog`, prefix `releases/android/`
npm run release:s3 -- --ensure-bucket --changelog-file path/to/changelog.json
```

See `../AGENTS.md` for the complete release runbook for both `cnc-blog` and `cnc-mini-games`.
