/**
 * Lean replacement for `@lynx-js/web-core/dist/client/wasm.js`.
 *
 * Android `minSdk = 26` uses Play-Store-updated Chromium WebView (Chrome 92+),
 * which natively supports WebAssembly SIMD and reference types. Importing only
 * the standard client WASM removes `legacy-wasm-js` (~24 KiB JS), the duplicate
 * fallback `client_legacy/client_bg.wasm` (~183 KiB WASM), and the two boot-time
 * `wasm-feature-detect` micro-WASM probes.
 */
import * as clientWasm from '__lynx_client_wasm_js__';

const WorkerGlobalScopeCtor = (
  globalThis as { WorkerGlobalScope?: new (...args: never[]) => unknown }
).WorkerGlobalScope;
const isWorker =
  typeof WorkerGlobalScopeCtor === 'function' && self instanceof WorkerGlobalScopeCtor;

async function compileClientWasm(): Promise<WebAssembly.Module> {
  const wasmUrl = new URL(
    /* webpackChunkName: "standard-wasm" */
    /* webpackMode: "eager" */
    /* webpackFetchPriority: "high" */
    '__lynx_client_wasm_bin__',
    import.meta.url,
  );
  const responsePromise = fetch(wasmUrl, { credentials: 'same-origin' });
  if (typeof WebAssembly.compileStreaming === 'function') {
    try {
      return await WebAssembly.compileStreaming(responsePromise);
    } catch {
      const retry = await fetch(wasmUrl, { credentials: 'same-origin' });
      return WebAssembly.compile(await retry.arrayBuffer());
    }
  }
  const response = await responsePromise;
  return WebAssembly.compile(await response.arrayBuffer());
}

export const wasmInstance = clientWasm;
export const wasmModule: WebAssembly.Module | undefined = isWorker
  ? undefined
  : await compileClientWasm();

if (!isWorker && wasmModule) {
  await wasmInstance.default({ module_or_path: wasmModule });
}
