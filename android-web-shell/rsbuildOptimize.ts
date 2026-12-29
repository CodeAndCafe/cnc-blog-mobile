import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RsbuildPlugin } from '@rsbuild/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');

const SHIM_DIR = path.join(__dirname, 'src', 'shims');
const EMPTY_MARKUP_ENCODER_PATH = path.join(SHIM_DIR, 'emptyMarkupEncoder.ts');
const CLIENT_WASM_SHIM_PATH = path.join(SHIM_DIR, 'lynxClientWasm.ts');
const USED_WEB_ELEMENTS_JS_PATH = path.join(SHIM_DIR, 'webElementsUsed.ts');
const USED_WEB_ELEMENTS_CSS_PATH = path.join(SHIM_DIR, 'webElementsUsed.css');

const LYNX_CLIENT_WASM_JS_PATH = path.join(
  mobileRoot,
  'node_modules',
  '@lynx-js',
  'web-core',
  'binary',
  'client',
  'client.js',
);
const LYNX_CLIENT_WASM_BIN_PATH = path.join(
  mobileRoot,
  'node_modules',
  '@lynx-js',
  'web-core',
  'binary',
  'client',
  'client_bg.wasm',
);

export interface LynxShellOptimizeOptions {
  /** Public URL prefix for assets (e.g. `'/_mobile/'` or `'/'`). */
  assetPrefix: string;
  /** URL path for `main.web.bundle` preload (e.g. `'/_mobile/main.web.bundle'` or `'/main.web.bundle'`). */
  bundleHref: string;
  /**
   * When true, copies `dist/main.web.bundle` to content-hashed `static/bundle/main.<hash>.web.bundle`
   * so Chromium serves it as `Cache-Control: immutable`, eliminating duplicate preload+worker fetches
   * and skipping APK zip decompression on repeat cold boots.
   */
  fingerprintBundle?: boolean;
}

function resolveFingerprintedBundle(assetPrefix: string): {
  srcPath: string;
  relPath: string;
  href: string;
} | null {
  const srcPath = path.join(mobileRoot, 'dist', 'main.web.bundle');
  if (!fs.existsSync(srcPath)) {
    return null;
  }
  const hash10 = crypto
    .createHash('sha256')
    .update(fs.readFileSync(srcPath))
    .digest('hex')
    .slice(0, 10);
  const relPath = `static/bundle/main.${hash10}.web.bundle`;
  return {
    srcPath,
    relPath,
    href: `${assetPrefix}${relPath}`,
  };
}

/**
 * Rsbuild plugin that:
 * 1. Prunes dead `@lynx-js/web-core` chunks (`web-core-markup-encoder` + encoder WASM,
 *    `legacy-wasm-js` + duplicate legacy WASM) and trims `@lynx-js/web-elements` to
 *    strictly the elements used in `src/` (removing `xmarkdown-deps` and 11 unused elements).
 * 2. Optionally fingerprints `dist/main.web.bundle` into `static/bundle/main.<hash>.web.bundle`
 *    for immutable Chromium caching with zero double-fetch across document preload + decode worker.
 * 3. Injects dynamic `<link rel="preload">` / `<link rel="modulepreload">` hints into
 *    `index.html` for the bundle, active Lynx WASM module, and eager `web-core` boot chunks.
 */
export function pluginLynxShellOptimize(options: LynxShellOptimizeOptions): RsbuildPlugin {
  const normalizedPrefix = options.assetPrefix.endsWith('/')
    ? options.assetPrefix
    : `${options.assetPrefix}/`;
  const fingerprinted = options.fingerprintBundle
    ? resolveFingerprintedBundle(normalizedPrefix)
    : null;
  const effectiveBundleHref = fingerprinted?.href ?? options.bundleHref;

  return {
    name: 'cnc-lynx-shell-optimize',
    setup(api) {
      api.modifyRsbuildConfig((config) => {
        config.source = config.source ?? {};
        config.source.define = {
          ...(config.source.define ?? {}),
          __CNC_BUNDLE_URL__: JSON.stringify(effectiveBundleHref),
        };
        return config;
      });

      api.onAfterBuild(() => {
        if (!fingerprinted) return;
        const distRoot = api.context.distPath;
        const dstPath = path.join(distRoot, fingerprinted.relPath);
        fs.mkdirSync(path.dirname(dstPath), { recursive: true });
        fs.copyFileSync(fingerprinted.srcPath, dstPath);
      });
      api.modifyRspackConfig((config, { rspack }) => {
        config.resolve = config.resolve ?? {};
        const existingAlias = config.resolve.alias;
        const aliasMap: Record<string, string | false | string[]> =
          existingAlias && !Array.isArray(existingAlias)
            ? { ...(existingAlias as Record<string, string | false | string[]>) }
            : {};

        aliasMap['@lynx-js/web-elements/all'] = USED_WEB_ELEMENTS_JS_PATH;
        aliasMap['@lynx-js/web-elements/index.css'] = USED_WEB_ELEMENTS_CSS_PATH;
        aliasMap['__lynx_client_wasm_js__'] = LYNX_CLIENT_WASM_JS_PATH;
        aliasMap['__lynx_client_wasm_bin__'] = LYNX_CLIENT_WASM_BIN_PATH;
        config.resolve.alias = aliasMap;

        config.plugins = config.plugins ?? [];
        config.plugins.push(
          // Replace the lazy buildless Lynx XML markup encoder imported inside decode.worker.js.
          new rspack.NormalModuleReplacementPlugin(
            /encode[\\/]xmlToTasmJSON\.js$/,
            (resource: { context?: string; request: string }) => {
              if (resource.context?.includes('@lynx-js')) {
                resource.request = EMPTY_MARKUP_ENCODER_PATH;
              }
            },
          ),
          // Replace web-core's dual-WASM loader with the standard SIMD+ref-types WASM loader.
          new rspack.NormalModuleReplacementPlugin(
            /(?:^|[\\/])wasm\.js$/,
            (resource: { context?: string; request: string }) => {
              if (
                resource.context?.includes('@lynx-js') &&
                resource.context?.includes('web-core')
              ) {
                resource.request = CLIENT_WASM_SHIM_PATH;
              }
            },
          ),
        );

        return config;
      });

      api.modifyHTMLTags(({ headTags, bodyTags }, { compilation }) => {
        const assetNames = compilation
          .getAssets()
          .map((asset) => asset.name.replace(/\\/g, '/'));

        const wasmAssets = assetNames.filter(
          (name) => name.startsWith('static/wasm/') && name.endsWith('.wasm'),
        );

        const eagerScriptSet = new Set<string>();
        const eagerWorkerSet = new Set<string>();

        // Resolve full async chunk groups (including split vendor siblings like m.*.js / o.*.js)
        // for eager boot chunks loaded immediately when <lynx-view> mounts.
        const chunkGroups = (
          compilation as unknown as {
            chunkGroups?: Iterable<{
              name?: string;
              chunks?: Iterable<{ files?: Iterable<string> }>;
            }>;
          }
        ).chunkGroups;

        if (chunkGroups) {
          for (const group of chunkGroups) {
            const gName = group.name ?? '';
            if (gName === 'web-core-main-chunk' || gName === 'web-elements') {
              for (const chunk of group.chunks ?? []) {
                for (const file of chunk.files ?? []) {
                  const norm = file.replace(/\\/g, '/');
                  if (norm.startsWith('static/js/async/') && norm.endsWith('.js')) {
                    eagerScriptSet.add(norm);
                  }
                }
              }
            }
          }
        }

        for (const name of assetNames) {
          if (name.startsWith('static/js/async/') && name.endsWith('.js')) {
            if (name.includes('web-core-main-chunk') || name.includes('web-elements')) {
              eagerScriptSet.add(name);
            } else if (
              name.includes('web-core-template-loader-thread') ||
              name.includes('web-core-worker-chunk')
            ) {
              eagerWorkerSet.add(name);
            }
          }
        }

        const preloadTags: typeof headTags = [
          {
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: effectiveBundleHref,
              as: 'fetch',
              crossorigin: 'anonymous',
              fetchpriority: 'high',
            },
          },
        ];

        for (const wasmAsset of wasmAssets) {
          preloadTags.push({
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: `${normalizedPrefix}${wasmAsset}`,
              as: 'fetch',
              crossorigin: 'anonymous',
              fetchpriority: 'high',
            },
          });
        }

        for (const chunkAsset of eagerScriptSet) {
          preloadTags.push({
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: `${normalizedPrefix}${chunkAsset}`,
              as: 'script',
            },
          });
        }

        for (const workerAsset of eagerWorkerSet) {
          preloadTags.push({
            tag: 'link',
            attrs: {
              rel: 'modulepreload',
              href: `${normalizedPrefix}${workerAsset}`,
            },
          });
        }

        // Insert preloads right before the first <script> tag in <head> so Chromium's
        // preload scanner fetches bundle + WASM + web-core in parallel with lib-react/index.js.
        const firstScriptIdx = headTags.findIndex((tag) => tag.tag === 'script');
        if (firstScriptIdx >= 0) {
          headTags.splice(firstScriptIdx, 0, ...preloadTags);
        } else {
          headTags.push(...preloadTags);
        }

        return { headTags, bodyTags };
      });
    },
  };
}
