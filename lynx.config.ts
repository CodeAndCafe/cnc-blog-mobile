import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginQRCode } from '@lynx-js/qrcode-rsbuild-plugin';
import { pluginReactLynx } from '@lynx-js/react-rsbuild-plugin';
import { defineConfig } from '@lynx-js/rspeedy';
import { CSS as cssSerializer, LynxTemplatePlugin } from '@lynx-js/template-webpack-plugin';
import type { RsbuildPlugin } from '@rsbuild/core';
import { pluginSass } from '@rsbuild/plugin-sass';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// 1. Build-time Compact Locale Packer (zero dropped strings in BTS; cold-start
//    subset in MTS; src/locales/*.json remain 100% untouched on disk for tests)
// ---------------------------------------------------------------------------
function flattenLocaleObj(
  obj: Record<string, unknown>,
  prefix = '',
  out: Record<string, string> = {},
): Record<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenLocaleObj(v as Record<string, unknown>, key, out);
    } else if (typeof v === 'string') {
      out[key] = v;
    }
  }
  return out;
}

function packLocaleEntries(
  keys: string[],
  enMap: Record<string, string>,
  viMap: Record<string, string>,
  jaMap: Record<string, string>,
): { d: string; k: string; e: string; v: string; j: string } {
  const sorted = [...keys].sort();
  let prev = '';
  const encodedKeys: string[] = [];
  for (const key of sorted) {
    let common = 0;
    const maxLen = Math.min(prev.length, key.length);
    while (common < maxLen && prev[common] === key[common]) {
      common += 1;
    }
    encodedKeys.push(common >= 3 ? `${common}:${key.slice(common)}` : key);
    prev = key;
  }
  const eVals = sorted.map((key) => enMap[key] ?? '');
  // Empty slot in vi/ja falls back to tables.en[idx] in lookupTranslation with 0 runtime cost
  const vVals = sorted.map((key) => {
    const v = viMap[key] ?? '';
    return v === (enMap[key] ?? '') ? '' : v;
  });
  const jVals = sorted.map((key) => {
    const j = jaMap[key] ?? '';
    return j === (enMap[key] ?? '') ? '' : j;
  });
  const allStrings = [...encodedKeys, ...eVals, ...vVals, ...jVals];
  const candidates = ['~', '^', '|', '\t'];
  const sep = candidates.find((c) => allStrings.every((s) => !s.includes(c))) ?? '\t';
  return {
    d: sep,
    k: encodedKeys.join(sep),
    e: eVals.join(sep),
    v: vVals.join(sep),
    j: jVals.join(sep),
  };
}

const MTS_EXACT_LOCALE_KEYS = new Set([
  'chat.dmAuthor',
  'common.blogHero',
  'common.clear',
  'common.loading',
  'common.retry',
  'pages.about.title',
  'pages.detail.editPost',
  'pages.forgotPassword.title',
  'pages.login.submitBtn',
  'pages.profile.title',
  'pages.register.title',
  'share.button',
]);

function isMtsColdStartLocaleKey(key: string): boolean {
  return (
    key.startsWith('tabs.') ||
    key.startsWith('header.') ||
    key.startsWith('pages.posts.') ||
    MTS_EXACT_LOCALE_KEYS.has(key)
  );
}

function pluginCompactLocales(): RsbuildPlugin {
  return {
    name: 'cnc-compact-locales',
    setup(api) {
      api.transform({ test: /[\\/]src[\\/]i18n[\\/]messages\.ts$/ }, () => {
        const localesDir = path.join(ROOT_DIR, 'src', 'locales');
        const en = flattenLocaleObj(
          JSON.parse(fs.readFileSync(path.join(localesDir, 'en.json'), 'utf8')) as Record<
            string,
            unknown
          >,
        );
        const vi = flattenLocaleObj(
          JSON.parse(fs.readFileSync(path.join(localesDir, 'vi.json'), 'utf8')) as Record<
            string,
            unknown
          >,
        );
        const ja = flattenLocaleObj(
          JSON.parse(fs.readFileSync(path.join(localesDir, 'ja.json'), 'utf8')) as Record<
            string,
            unknown
          >,
        );

        const allKeys = Object.keys(en);
        const mtsKeys = allKeys.filter(isMtsColdStartLocaleKey);
        const btsPack = packLocaleEntries(allKeys, en, vi, ja);
        const mtsPack = packLocaleEntries(mtsKeys, en, vi, ja);

        return `
const PACK = __MAIN_THREAD__ ? ${JSON.stringify(mtsPack)} : ${JSON.stringify(btsPack)};
let keyIndex;
let tables;
function ensureInit() {
  if (keyIndex) return;
  keyIndex = new Map();
  let prev = '';
  const parts = PACK.k.split(PACK.d);
  for (let i = 0; i < parts.length; i += 1) {
    const raw = parts[i];
    const colon = raw.indexOf(':');
    const key = colon > 0 && colon <= 2 ? prev.slice(0, Number(raw.slice(0, colon))) + raw.slice(colon + 1) : raw;
    keyIndex.set(key, i);
    prev = key;
  }
  tables = { en: PACK.e.split(PACK.d), vi: PACK.v.split(PACK.d), ja: PACK.j.split(PACK.d) };
}
export function lookupTranslation(locale, key) {
  ensureInit();
  const idx = keyIndex.get(key);
  if (idx === undefined) return undefined;
  return (tables[locale] && tables[locale][idx]) || tables.en[idx] || undefined;
}
`;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Build-time Cascade-Safe Binary CSS Optimizer (runs right before Lynx
//    encodeCSS on unified cssMap; source .scss files remain 100% untouched)
// ---------------------------------------------------------------------------
interface CssDeclNode {
  name: string;
  value: string;
  type?: string;
  defaultValueMap?: Record<string, string>;
}

interface CssStyleRuleNode {
  type: string;
  selectorText?: { value: string };
  style?: CssDeclNode[];
  variables?: Record<string, string>;
}

interface CssSerializerLike {
  parse(css: string): { root: CssStyleRuleNode[]; errors?: unknown[] };
}

function collectFiles(dir: string, pred: (name: string) => boolean): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__' && entry.name !== 'node_modules') {
        out.push(...collectFiles(full, pred));
      }
    } else if (pred(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function propFamily(prop: string): string {
  if (prop.startsWith('--')) return prop;
  if (prop.startsWith('border-radius')) return 'border-radius';
  if (prop.startsWith('border')) return 'border';
  if (prop.startsWith('margin')) return 'margin';
  if (prop.startsWith('padding')) return 'padding';
  if (prop.startsWith('background')) return 'background';
  if (prop.startsWith('flex')) return 'flex';
  if (prop.startsWith('font')) return 'font';
  if (prop.startsWith('overflow')) return 'overflow';
  if (
    prop === 'top' ||
    prop === 'right' ||
    prop === 'bottom' ||
    prop === 'left' ||
    prop.startsWith('inset')
  ) {
    return 'inset';
  }
  if (prop.startsWith('gap') || prop.includes('-gap')) return 'gap';
  if (prop.startsWith('animation')) return 'animation';
  if (prop.startsWith('transition')) return 'transition';
  return prop;
}

function restoreVarValue(decl: CssDeclNode): string {
  return decl.value.replaceAll(/\{\{(--[^}]+)\}\}/g, (_, vn: string) => {
    const fb = decl.type === 'css_var' ? decl.defaultValueMap?.[vn] : undefined;
    return fb ? `var(${vn}, ${fb})` : `var(${vn})`;
  });
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360;
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function rgbaToShortestHex(r: number, g: number, b: number, a = 1): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const ai = Math.round(Math.max(0, Math.min(1, a)) * 255);
  const hex = ai >= 255 ? `#${h(r)}${h(g)}${h(b)}` : `#${h(r)}${h(g)}${h(b)}${h(ai)}`;
  if (hex.length === 7 && hex[1] === hex[2] && hex[3] === hex[4] && hex[5] === hex[6]) {
    return `#${hex[1]}${hex[3]}${hex[5]}`;
  }
  if (
    hex.length === 9 &&
    hex[1] === hex[2] &&
    hex[3] === hex[4] &&
    hex[5] === hex[6] &&
    hex[7] === hex[8]
  ) {
    return `#${hex[1]}${hex[3]}${hex[5]}${hex[7]}`;
  }
  return hex;
}

const SHORT_VAR_ALPHA = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function genShortVarName(index: number): string {
  if (index < SHORT_VAR_ALPHA.length) return `--${SHORT_VAR_ALPHA[index]}`;
  const a = Math.floor((index - SHORT_VAR_ALPHA.length) / SHORT_VAR_ALPHA.length);
  const b = (index - SHORT_VAR_ALPHA.length) % SHORT_VAR_ALPHA.length;
  return `--${SHORT_VAR_ALPHA[a]}${SHORT_VAR_ALPHA[b]}`;
}

function approxDeclBinCost(prop: string, val: string): number {
  const tokenCount = (val.match(/[(),\s]+/g)?.length ?? 0) + 1;
  return prop.length + val.length + tokenCount * 16 + 20;
}

function approxSelBinCost(sel: string): number {
  const parts = sel.split(/(?=[\s,.#:>~+[])/).filter(Boolean).length;
  return sel.length + parts * 18 + 6;
}

interface ParsedRule {
  idx: number;
  sel: string;
  decls: Map<string, string>;
}

function runCascadeSafeBiclique(
  tierRules: ParsedRule[],
  canHoist: (rule: ParsedRule, prop: string, val: string) => boolean,
  allowCustomProps: boolean,
  maxIters: number,
): Array<{ sel: string; decls: Array<[string, string]> }> {
  const editable = tierRules.map((r) => {
    const dm = new Map<string, string>();
    const pinned = new Map<string, string>();
    for (const [p, v] of r.decls.entries()) {
      if ((allowCustomProps || !p.startsWith('--')) && canHoist(r, p, v)) {
        dm.set(p, v);
      } else {
        pinned.set(p, v);
      }
    }
    return { r, dm, pinned };
  });

  const bundles: Array<{ decls: string[]; idxSet: Set<number> }> = [];
  for (let iter = 0; iter < maxIters; iter += 1) {
    const dToIdx = new Map<string, number[]>();
    for (let i = 0; i < editable.length; i += 1) {
      for (const [p, v] of editable[i].dm.entries()) {
        const k = `${p}\0${v}`;
        const list = dToIdx.get(k);
        if (list) list.push(i);
        else dToIdx.set(k, [i]);
      }
    }

    const seeds = [...dToIdx.entries()]
      .filter(([, arr]) => arr.length >= 2)
      .map(([k, arr]) => {
        const [p, v] = k.split('\0');
        return { k, p, v, arr, est: approxDeclBinCost(p, v) * (arr.length - 1) };
      })
      .sort((a, b) => b.est - a.est)
      .slice(0, 260);

    let best: { decls: string[]; idxSet: Set<number>; gain: number } | null = null;
    for (const seed of seeds) {
      let curIdx = new Set<number>(seed.arr);
      const curDecls = [seed.k];
      let curCost = approxDeclBinCost(seed.p, seed.v);

      const calcGain = (dc: number, idxSet: Set<number>, declLen: number): number => {
        let sc = 0;
        for (const i of idxSet) {
          const empties = editable[i].pinned.size === 0 && editable[i].dm.size === declLen;
          sc += empties ? -68 : approxSelBinCost(editable[i].r.sel);
        }
        return dc * (idxSet.size - 1) - sc - 40;
      };

      let gain = calcGain(curCost, curIdx, 1);
      for (let step = 0; step < 32; step += 1) {
        const co = new Map<string, number>();
        for (const i of curIdx) {
          for (const [p, v] of editable[i].dm.entries()) {
            const k = `${p}\0${v}`;
            if (curDecls.includes(k)) continue;
            co.set(k, (co.get(k) ?? 0) + 1);
          }
        }
        let bestAdd: { k: string; dc: number; inter: Set<number> } | null = null;
        let bestG = gain;
        for (const [k, cnt] of co.entries()) {
          if (cnt < 2) continue;
          const [p, v] = k.split('\0');
          const dc = approxDeclBinCost(p, v);
          const inter = new Set<number>([...curIdx].filter((i) => editable[i].dm.get(p) === v));
          const g2 = calcGain(curCost + dc, inter, curDecls.length + 1);
          if (g2 > bestG) {
            bestG = g2;
            bestAdd = { k, dc, inter };
          }
        }
        if (!bestAdd) break;
        curDecls.push(bestAdd.k);
        curCost += bestAdd.dc;
        curIdx = bestAdd.inter;
        gain = bestG;
      }

      if (gain > (best?.gain ?? 0)) {
        best = { decls: curDecls, idxSet: curIdx, gain };
      }
    }

    if (!best || best.gain < 24) break;
    bundles.push({ decls: best.decls, idxSet: best.idxSet });
    for (const i of best.idxSet) {
      for (const dk of best.decls) {
        editable[i].dm.delete(dk.split('\0')[0]);
      }
    }
  }

  const out: Array<{ sel: string; decls: Array<[string, string]> }> = [];
  for (const b of bundles) {
    out.push({
      sel: [...b.idxSet].map((i) => editable[i].r.sel).join(','),
      decls: b.decls.map((dk) => dk.split('\0') as [string, string]),
    });
  }
  for (const e of editable) {
    const merged: Array<[string, string]> = [...e.dm.entries(), ...e.pinned.entries()];
    if (merged.length > 0) {
      out.push({ sel: e.r.sel, decls: merged });
    }
  }
  return out;
}

function optimizeCssNodes(nodes: CssStyleRuleNode[], cssSerializer: CssSerializerLike): CssStyleRuleNode[] {
  const jsHostFiles = [
    ...collectFiles(path.join(ROOT_DIR, 'src'), (n) => /\.(ts|tsx|js)$/.test(n)),
    ...collectFiles(path.join(ROOT_DIR, 'android-web-shell', 'src'), (n) => /\.(ts|tsx|js|css|html)$/.test(n)),
    ...collectFiles(path.join(ROOT_DIR, 'web-preview', 'src'), (n) => /\.(ts|tsx|js|css|html)$/.test(n)),
  ];
  const jsHostCode = jsHostFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const preservedExternalVars = new Set<string>(
    [...jsHostCode.matchAll(/(?:var\(\s*|['"`]|[\s;:{])(--[a-z][a-z0-9-]*)/g)].map((m) => m[1]),
  );

  const styleFiles = collectFiles(path.join(ROOT_DIR, 'src'), (n) => /\.(scss|css)$/.test(n));
  const allCode = `${jsHostCode}\n${styleFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n')}`;
  const usedVars = new Set<string>([
    ...[...allCode.matchAll(/var\(\s*(--[a-z0-9-]+)/g)].map((m) => m[1]),
    ...preservedExternalVars,
  ]);

  const lightVars = new Set<string>();
  const darkVars = new Set<string>();
  const allDefinedVars = new Set<string>();
  const varFreq = new Map<string, number>();
  for (const node of nodes) {
    if (node.type !== 'StyleRule') continue;
    const sel = node.selectorText?.value.trim() ?? '';
    for (const d of node.style ?? []) {
      for (const m of restoreVarValue(d).matchAll(/--[a-z0-9-]+/g)) {
        varFreq.set(m[0], (varFreq.get(m[0]) ?? 0) + 1);
      }
    }
    for (const [k, v] of Object.entries(node.variables ?? {})) {
      allDefinedVars.add(k);
      if (sel === '.theme-light') lightVars.add(k);
      if (sel === '.theme-dark') darkVars.add(k);
      varFreq.set(k, (varFreq.get(k) ?? 0) + 1);
      for (const m of v.matchAll(/--[a-z0-9-]+/g)) {
        varFreq.set(m[0], (varFreq.get(m[0]) ?? 0) + 1);
      }
    }
  }
  const alwaysDefinedVars = new Set<string>([...lightVars].filter((v) => darkVars.has(v)));

  const compactRawVal = (val: string): string => {
    let v = val.replace(
      /rgba\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\)/g,
      (_, r: string, g: string, b: string, a: string) =>
        rgbaToShortestHex(+r, +g, +b, parseFloat(a)),
    );
    v = v.replace(
      /rgb\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\)/g,
      (_, r: string, g: string, b: string) => rgbaToShortestHex(+r, +g, +b, 1),
    );
    v = v.replace(
      /hsla\(\s*([0-9.]+)\s*,\s*([0-9.]+)%\s*,\s*([0-9.]+)%\s*,\s*([0-9.]+)\s*\)/g,
      (_, h: string, s: string, l: string, a: string) => {
        const [r, g, b] = hslToRgb(parseFloat(h), parseFloat(s), parseFloat(l));
        return rgbaToShortestHex(r, g, b, parseFloat(a));
      },
    );
    v = v.replace(
      /hsl\(\s*([0-9.]+)\s*,\s*([0-9.]+)%\s*,\s*([0-9.]+)%\s*\)/g,
      (_, h: string, s: string, l: string) => {
        const [r, g, b] = hslToRgb(parseFloat(h), parseFloat(s), parseFloat(l));
        return rgbaToShortestHex(r, g, b, 1);
      },
    );
    v = v.replace(/#([0-9a-fA-F])\1([0-9a-fA-F])\2([0-9a-fA-F])\3\b/g, '#$1$2$3');
    // Unwrap nested var(--a, var(--b[, fb])) which Lynx CSS parser rejects
    v = v.replace(
      /var\(\s*(--[a-z0-9-]+)\s*,\s*var\(\s*(--[a-z0-9-]+)(?:\s*,\s*([^()]+))?\)\s*\)/g,
      (_, v1: string, v2: string, fb?: string) => {
        if (alwaysDefinedVars.has(v1) || allDefinedVars.has(v1)) return `var(${v1})`;
        return alwaysDefinedVars.has(v2) || !fb ? `var(${v2})` : `var(${v2}, ${fb.trim()})`;
      },
    );
    v = v.replace(/var\(\s*(--[a-z0-9-]+)\s*,\s*([^()]+)\)/g, (full, vn: string) =>
      alwaysDefinedVars.has(vn) ? `var(${vn})` : full,
    );
    v = v.replace(/\b0px\b/g, '0').replace(/\b0\.(\d)/g, '.$1');
    v = v.replace(/\s*,\s*/g, ',');
    return v;
  };

  // Detect theme-invariant short constant CSS vars (identical across light/dark/all presets/a11y)
  // AND exact alias CSS vars (identical signature across every var-defining rule)
  const varBlockRules = nodes.filter(
    (n) => n.type === 'StyleRule' && Object.keys(n.variables ?? {}).length > 0,
  );
  const rawBaseL = new Map<string, string>();
  const rawBaseD = new Map<string, string>();
  for (const r of varBlockRules) {
    const sel = r.selectorText?.value.trim() ?? '';
    if (sel === '.theme-light') {
      for (const [k, v] of Object.entries(r.variables ?? {})) rawBaseL.set(k, compactRawVal(v));
    } else if (sel === '.theme-dark') {
      for (const [k, v] of Object.entries(r.variables ?? {})) rawBaseD.set(k, compactRawVal(v));
    }
  }

  const inlineConstVars = new Map<string, string>();
  const sigToVars = new Map<string, string[]>();
  for (const vn of allDefinedVars) {
    const distinctVals = new Set<string>();
    const sigParts: string[] = [];
    for (const r of varBlockRules) {
      const sel = r.selectorText?.value.trim() ?? '';
      let rawV = r.variables?.[vn];
      let cv = rawV !== undefined ? compactRawVal(rawV) : undefined;
      if (cv === undefined && sel.includes('.preset-')) {
        cv = sel.includes('.theme-dark') ? rawBaseD.get(vn) : rawBaseL.get(vn);
      }
      if (cv !== undefined) distinctVals.add(cv);
      sigParts.push(cv ?? '<U>');
    }
    if (
      distinctVals.size === 1 &&
      alwaysDefinedVars.has(vn) &&
      !preservedExternalVars.has(vn)
    ) {
      const onlyVal = [...distinctVals][0];
      if (onlyVal.length <= 10 && !onlyVal.includes('var(')) {
        inlineConstVars.set(vn, onlyVal);
        continue;
      }
    }
    const sig = sigParts.join('|');
    const list = sigToVars.get(sig);
    if (list) list.push(vn);
    else sigToVars.set(sig, [vn]);
  }

  // Collapse exact alias CSS vars (prefer preservedExternalVars as canonical target)
  const aliasVarToCanon = new Map<string, string>();
  for (const group of sigToVars.values()) {
    if (group.length < 2) continue;
    const canon = group.find((v) => preservedExternalVars.has(v)) ?? group[0];
    for (const vn of group) {
      if (vn !== canon && !preservedExternalVars.has(vn)) {
        aliasVarToCanon.set(vn, canon);
      }
    }
  }

  // Mangle remaining CSS-only custom properties (never referenced from JS/TS/host shells)
  const varRename = new Map<string, string>();
  let shortVarIdx = 0;
  for (const [vn] of [...varFreq.entries()].sort((a, b) => b[1] - a[1])) {
    if (
      preservedExternalVars.has(vn) ||
      !allDefinedVars.has(vn) ||
      inlineConstVars.has(vn) ||
      aliasVarToCanon.has(vn)
    ) {
      continue;
    }
    varRename.set(vn, genShortVarName(shortVarIdx++));
  }

  const compactVal = (val: string): string => {
    let v = compactRawVal(val);
    v = v.replace(/var\(\s*(--[a-z0-9-]+)\s*\)/g, (full, vn: string) => {
      const inlined = inlineConstVars.get(vn);
      if (inlined !== undefined) return inlined;
      const canon = aliasVarToCanon.get(vn) ?? vn;
      const mapped = varRename.get(canon);
      return mapped ? `var(${mapped})` : `var(${canon})`;
    });
    v = v.replace(/var\(\s*(--[a-z0-9-]+)(\s*,)/g, (full, vn: string, comma: string) => {
      const canon = aliasVarToCanon.get(vn) ?? vn;
      const mapped = varRename.get(canon);
      return mapped ? `var(${mapped}${comma}` : `var(${canon}${comma}`;
    });
    return v;
  };

  const baseLightMap = new Map<string, string>();
  const baseDarkMap = new Map<string, string>();
  const rules: ParsedRule[] = [];
  const nonStyleRules: CssStyleRuleNode[] = [];

  for (let idx = 0; idx < nodes.length; idx += 1) {
    const node = nodes[idx];
    if (node.type !== 'StyleRule') {
      nonStyleRules.push(node);
      continue;
    }
    const sel = node.selectorText?.value.trim() ?? '';
    const dm = new Map<string, string>();
    for (const d of node.style ?? []) {
      const val = compactVal(restoreVarValue(d));
      dm.set(d.name, d.name === 'border' && val === 'none' ? '0' : val);
    }
    for (const [k, v] of Object.entries(node.variables ?? {})) {
      if (!usedVars.has(k) || inlineConstVars.has(k) || aliasVarToCanon.has(k)) continue;
      const cv = compactVal(v);
      const outKey = varRename.get(k) ?? k;
      dm.set(outKey, cv);
      if (sel === '.theme-light') baseLightMap.set(outKey, cv);
      if (sel === '.theme-dark') baseDarkMap.set(outKey, cv);
    }
    if (sel.includes('.preset-')) {
      const base = sel.includes('.theme-dark') ? baseDarkMap : baseLightMap;
      for (const [k, v] of [...dm.entries()]) {
        if (base.get(k) === v) dm.delete(k);
      }
    }
    if (dm.size === 0) continue;

    // Expand comma-separated pure single-class, :active, or .theme-dark .cls lists so all join biclique pool
    const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
    const allSimple = parts.length > 1 && parts.every((p) => /^\.[a-zA-Z0-9_-]+$/.test(p));
    const allActive = parts.length > 1 && parts.every((p) => /^\.[a-zA-Z0-9_-]+:active$/.test(p));
    const allDarkSimple =
      parts.length > 1 && parts.every((p) => /^\.theme-dark\s+\.[a-zA-Z0-9_-]+$/.test(p));
    if (allSimple || allActive || allDarkSimple) {
      for (const p of parts) {
        rules.push({ idx, sel: p, decls: new Map(dm) });
      }
    } else {
      rules.push({ idx, sel, decls: dm });
    }
  }

  const classFirstOrder = new Map<string, number>();
  const classProps = new Map<string, Map<string, string>>();
  for (const r of rules) {
    if (/^\.[a-zA-Z0-9_-]+$/.test(r.sel)) {
      const cls = r.sel.slice(1);
      if (!classFirstOrder.has(cls)) classFirstOrder.set(cls, r.idx);
      let pm = classProps.get(cls);
      if (!pm) {
        pm = new Map();
        classProps.set(cls, pm);
      }
      for (const [p, v] of r.decls.entries()) pm.set(propFamily(p), v);
    }
  }

  const coOccurs = new Map<string, Set<string>>();
  for (const f of collectFiles(path.join(ROOT_DIR, 'src'), (n) => n.endsWith('.tsx'))) {
    const txt = fs.readFileSync(f, 'utf8');
    for (const m of txt.matchAll(
      /className\s*=\s*(?:"([^"]+)"|'([^']+)'|\{`([^`]+)`\}|\{([^}]+)\})/g,
    )) {
      const expr = m[1] || m[2] || m[3] || m[4] || '';
      const toks = [
        ...new Set(
          [...expr.matchAll(/\b([a-z][a-z0-9_-]{2,})\b/g)]
            .map((x) => x[1])
            .filter((t) => classFirstOrder.has(t)),
        ),
      ];
      if (toks.length >= 2) {
        for (const a of toks) {
          let set = coOccurs.get(a);
          if (!set) {
            set = new Set();
            coOccurs.set(a, set);
          }
          for (const b of toks) if (b !== a) set.add(b);
        }
      }
    }
  }

  const canSafelyHoist = (r: ParsedRule, prop: string, val: string): boolean => {
    const cls = r.sel.slice(1);
    const peers = coOccurs.get(cls);
    if (!peers) return true;
    const fam = propFamily(prop);
    for (const peer of peers) {
      const peerIdx = classFirstOrder.get(peer);
      if (peerIdx !== undefined && peerIdx < r.idx) {
        const peerVal = classProps.get(peer)?.get(fam);
        if (peerVal !== undefined && peerVal !== val) return false;
      }
    }
    return true;
  };

  const tierBaseTokens: ParsedRule[] = [];
  const tierPresets: ParsedRule[] = [];
  const tierSimple: ParsedRule[] = [];
  const tierActive: ParsedRule[] = [];
  const tierDarkSimple: ParsedRule[] = [];
  const tierDarkComplex: ParsedRule[] = [];
  const tierA11y: ParsedRule[] = [];
  const tierOther: ParsedRule[] = [];

  for (const r of rules) {
    const s = r.sel;
    if (s === '.theme-light' || s === '.theme-dark') tierBaseTokens.push(r);
    else if (/^\.app-shell\.theme-(?:light|dark)\.preset-/.test(s)) tierPresets.push(r);
    else if (s.includes('.a11y-')) tierA11y.push(r);
    else if (/^\.[a-zA-Z0-9_-]+$/.test(s)) tierSimple.push(r);
    else if (/^\.[a-zA-Z0-9_-]+:active$/.test(s)) tierActive.push(r);
    else if (/^\.theme-dark\s+\.[a-zA-Z0-9_-]+$/.test(s)) tierDarkSimple.push(r);
    else if (s.includes('.theme-dark')) tierDarkComplex.push(r);
    else tierOther.push(r);
  }

  const canSafelyHoistDark = (r: ParsedRule, prop: string, val: string): boolean => {
    const m = /^\.theme-dark\s+\.([a-zA-Z0-9_-]+)$/.exec(r.sel);
    if (!m) return false;
    const cls = m[1];
    const peers = coOccurs.get(cls);
    if (!peers) return true;
    const fam = propFamily(prop);
    for (const peer of peers) {
      const peerIdx = classFirstOrder.get(peer);
      if (peerIdx !== undefined && peerIdx < r.idx) {
        const peerVal = classProps.get(peer)?.get(fam);
        if (peerVal !== undefined && peerVal !== val) return false;
      }
    }
    return true;
  };

  const mergeSameSel = (arr: ParsedRule[]): ParsedRule[] => {
    const bySel = new Map<string, ParsedRule>();
    const res: ParsedRule[] = [];
    for (const r of arr) {
      const prev = bySel.get(r.sel);
      if (prev) {
        for (const [k, v] of r.decls.entries()) prev.decls.set(k, v);
        prev.idx = r.idx;
      } else {
        const copy: ParsedRule = { idx: r.idx, sel: r.sel, decls: new Map(r.decls) };
        bySel.set(r.sel, copy);
        res.push(copy);
      }
    }
    return res;
  };

  // Strip redundant .app-shell qualifier from .preset-* and .a11y-* (these classes ONLY exist on .app-shell)
  const slimPresets: ParsedRule[] = tierPresets.map((r) => ({
    ...r,
    sel: r.sel.replace(/^\.app-shell(\.theme-(?:light|dark)\.preset-)/, '$1'),
  }));
  const slimA11y: ParsedRule[] = tierA11y.map((r) => ({
    ...r,
    sel: r.sel
      .replaceAll('.app-shell.theme-light.a11y-', '.theme-light.a11y-')
      .replaceAll('.app-shell.theme-dark.a11y-', '.theme-dark.a11y-')
      .replaceAll('.app-shell.a11y-', '.a11y-'),
  }));

  // Fuse exact-identical non-theme a11y rules across files and deduplicate comma selectors
  const fusedA11y: ParsedRule[] = [];
  const a11yByDeclSig = new Map<string, ParsedRule>();
  for (const r of slimA11y) {
    const isThemeToken = r.sel.includes('theme-light.a11y') || r.sel.includes('theme-dark.a11y');
    if (isThemeToken) {
      fusedA11y.push(r);
      continue;
    }
    const sig = [...r.decls.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([p, v]) => `${p}:${v}`)
      .join(';');
    const prev = a11yByDeclSig.get(sig);
    if (prev) {
      const mergedSels = new Set([
        ...prev.sel.split(',').map((s) => s.trim()),
        ...r.sel.split(',').map((s) => s.trim()),
      ]);
      prev.sel = [...mergedSels].filter(Boolean).join(',');
    } else {
      const copy: ParsedRule = {
        idx: r.idx,
        sel: [...new Set(r.sel.split(',').map((s) => s.trim()).filter(Boolean))].join(','),
        decls: new Map(r.decls),
      };
      a11yByDeclSig.set(sig, copy);
      fusedA11y.push(copy);
    }
  }

  // Mutually exclusive .preset-* blocks on .app-shell can share identical custom props safely
  const optPresets = runCascadeSafeBiclique(slimPresets, () => true, true, 220);
  const optSimple = runCascadeSafeBiclique(mergeSameSel(tierSimple), canSafelyHoist, false, 950);
  const optActive = runCascadeSafeBiclique(mergeSameSel(tierActive), () => true, false, 160);
  const optDarkSimple = runCascadeSafeBiclique(
    mergeSameSel(tierDarkSimple),
    canSafelyHoistDark,
    false,
    180,
  );
  const optA11y = runCascadeSafeBiclique(
    fusedA11y,
    (r) => !r.sel.includes('theme-light.a11y') && !r.sel.includes('theme-dark.a11y'),
    false,
    100,
  );

  // Merge duplicate selectors in tierOther and exact-identical declaration blocks in tierDarkComplex
  const mergedOther = mergeSameSel(tierOther);
  const mergedDarkComplex = mergeSameSel(tierDarkComplex);
  const fusedDarkComplex: ParsedRule[] = [];
  const darkComplexBySig = new Map<string, ParsedRule>();
  for (const r of mergedDarkComplex) {
    const sig = [...r.decls.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([p, v]) => `${p}:${v}`)
      .join(';');
    const prev = darkComplexBySig.get(sig);
    if (prev) {
      const mergedSels = new Set([
        ...prev.sel.split(',').map((s) => s.trim()),
        ...r.sel.split(',').map((s) => s.trim()),
      ]);
      prev.sel = [...mergedSels].filter(Boolean).join(',');
    } else {
      const copy: ParsedRule = { idx: r.idx, sel: r.sel, decls: new Map(r.decls) };
      darkComplexBySig.set(sig, copy);
      fusedDarkComplex.push(copy);
    }
  }

  const finalRules = [
    ...tierBaseTokens.map((r) => ({ sel: r.sel, decls: [...r.decls.entries()] })),
    ...optPresets,
    ...optSimple,
    ...mergedOther.map((r) => ({ sel: r.sel, decls: [...r.decls.entries()] })),
    ...optActive,
    ...optDarkSimple,
    ...fusedDarkComplex.map((r) => ({ sel: r.sel, decls: [...r.decls.entries()] })),
    ...optA11y,
  ];

  const finalCss = finalRules
    .map((r) => `${r.sel}{${r.decls.map(([p, v]) => `${p}:${v}`).join(';')}}`)
    .join('');
  const parsed = cssSerializer.parse(finalCss);
  if (parsed.errors && parsed.errors.length > 0) {
    return nodes;
  }
  return [...nonStyleRules, ...parsed.root];
}

function pluginOptimizeLynxCss(): RsbuildPlugin {
  return {
    name: 'cnc-optimize-lynx-css',
    setup(api) {
      api.modifyRspackConfig((config, { isProd }) => {
        if (!isProd) return config;
        config.plugins ??= [];
        config.plugins.push({
          name: 'CncLynxCssOptimizerPlugin',
          apply(compiler: Parameters<LynxTemplatePlugin['apply']>[0]) {
            compiler.hooks.thisCompilation.tap('CncLynxCssOptimizerPlugin', (compilation) => {
              const hooks = LynxTemplatePlugin.getLynxTemplatePluginHooks(compilation);
              hooks.beforeEncode.tap(
                { name: 'CncLynxCssOptimizerPlugin', stage: 50 },
                (encodeOptions) => {
                  const cssMap = encodeOptions?.encodeData?.css?.cssMap as
                    | Record<string, CssStyleRuleNode[]>
                    | undefined;
                  if (cssMap && Array.isArray(cssMap['0']) && cssMap['0'].length > 0) {
                    cssMap['0'] = optimizeCssNodes(
                      cssMap['0'],
                      cssSerializer as unknown as CssSerializerLike,
                    );
                  }
                  return encodeOptions;
                },
              );
            });
          },
        });
        return config;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// 3. MTS-Only Pruner for Non-Home Pure-Logic Helper Modules
//    ReactLynx 0.129.5 requires 1:1 __snapshot_* creator parity between BTS
//    and MTS (DefinesInjection re-injects any missing BTS snapshots into MTS,
//    and SnapshotInstance throws if a snapshot is missing at runtime).
//    For non-Home pure-logic helper modules (0 JSX snapshots), we guard
//    module-level pure initializers like Set/Map tables with __MAIN_THREAD__
//    via an Rspack loader scoped strictly to issuerLayer === 'react:main-thread'
//    (never affecting BTS / react:background).
// ---------------------------------------------------------------------------
const MTS_PRUNABLE_HELPER_RE =
  /[\\/]src[\\/](?:screens[\\/](?:auth[\\/]authValidation|newPost[\\/]draftHelpers|about[\\/]aboutFormatters)|utils[\\/]socialShare|lib[\\/](?:emojiCatalog|chatStickers|composerFsm|chatDraftStore))\.ts$/;

function pluginMtsPruneHelpers(): RsbuildPlugin {
  return {
    name: 'cnc-mts-prune-helpers',
    setup(api) {
      // Annotate top-level Set/Map initializers in non-Home helper modules as
      // pure so Rspack tree-shakes them cleanly out of react:main-thread (MTS)
      // while preserving 100% identical runtime modules in react:background (BTS).
      api.transform({ test: MTS_PRUNABLE_HELPER_RE }, ({ code }) =>
        code
          .replace(/=\s*new Set\(/g, '= /*#__PURE__*/ new Set(')
          .replace(/=\s*new Map\(/g, '= /*#__PURE__*/ new Map('),
      );
    },
  };
}

export default defineConfig({
  source: {
    entry: './src/index.tsx',
  },
  plugins: [
    pluginQRCode({
      schema(url) {
        return `${url}?fullscreen=true`;
      },
    }),
    // NEVER enable extractStr: @lynx-js/web-core 0.27.0 crashes on __EXTRACT_STR_IDENT_FLAG__
    pluginReactLynx({
      optimizeBundleSize: true,
    }),
    pluginSass(),
    pluginCompactLocales(),
    pluginMtsPruneHelpers(),
    pluginOptimizeLynxCss(),
  ],
  output: {
    sourceMap: {
      js: false,
      css: false,
    },
    dataUriLimit: {
      image: 65536,
    },
    minify: {
      jsOptions: {
        minimizerOptions: {
          compress: {
            ecma: 2020,
            passes: 3,
            drop_debugger: true,
          },
          format: {
            comments: false,
          },
        },
      },
    },
  },
  environments: {
    web: {
      output: {
        assetPrefix: process.env.LYNX_WEB_ASSET_PREFIX || './',
      },
    },
    lynx: {},
  },
});
