/**
 * Build-time stub for `@lynx-js/web-core/dist/encode/xmlToTasmJSON.js`.
 *
 * The Android WebView shell and Web Preview exclusively load precompiled
 * `main.web.bundle` artifacts and never compile raw Lynx XML markup cards at
 * runtime. Replacing the runtime markup encoder removes `web-core-markup-encoder`
 * (~224 KiB JS) and `encode_bg.wasm` (~177 KiB WASM) from mobile assets.
 */

export function encodeLynxXML(): never {
  throw new Error('Runtime Lynx XML markup encoding is disabled in precompiled bundle builds.');
}

export function xmlToTasmJSON(): never {
  throw new Error('Runtime Lynx XML markup encoding is disabled in precompiled bundle builds.');
}

export function diagnoseDiscardedAtRules(): never[] {
  return [];
}
