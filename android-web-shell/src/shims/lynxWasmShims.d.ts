declare module '__lynx_client_wasm_js__' {
  export function defaultInit(moduleOrPath?: unknown): Promise<unknown>;
  export { defaultInit as default };
  export function initSync(module: unknown): unknown;
  export const MainThreadWasmContext: unknown;
  export const StyleSheetResource: unknown;
  export const RawStyleInfo: unknown;
  export const Rule: unknown;
  export const RulePrelude: unknown;
  export const Selector: unknown;
  export const encode_legacy_json_generated_raw_style_info: unknown;
  export const add_inline_style_raw_string_key: unknown;
  export const set_inline_styles_number_key: unknown;
  export const set_inline_styles_in_str: unknown;
  export const set_inline_styles_in_key_value_vec: unknown;
}

declare module '__lynx_client_wasm_bin__' {
  const url: string;
  export default url;
}
