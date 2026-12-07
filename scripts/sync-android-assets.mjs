#!/usr/bin/env node
/**
 * Mirrors `dist-android-web/` into `android/app/src/main/assets/mobile/`
 * for offline WebViewAssetLoader serving (`https://codeandcafe.com/_mobile/`).
 *
 * Excludes native-only `main.lynx.bundle` and source maps (`*.map`), and
 * asserts critical runtime assets (`index.html`, `main.web.bundle`, `*.wasm`)
 * are present and non-empty.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');

const sourceDir = path.join(mobileRoot, 'dist-android-web');
const targetDir = path.join(mobileRoot, 'android', 'app', 'src', 'main', 'assets', 'mobile');

function shouldSkip(entryName) {
  if (entryName === 'main.lynx.bundle') return true;
  if (entryName.endsWith('.map')) return true;
  return false;
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  let count = 0;
  let bytes = 0;

  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (shouldSkip(entry.name)) {
      continue;
    }
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);

    if (entry.isDirectory()) {
      const sub = copyTree(srcPath, dstPath);
      count += sub.count;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
      const stat = fs.statSync(dstPath);
      count += 1;
      bytes += stat.size;
    }
  }

  return { count, bytes };
}

function walkFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, base));
    } else if (entry.isFile()) {
      out.push({
        rel: path.relative(base, full).replace(/\\/g, '/'),
        size: fs.statSync(full).size,
      });
    }
  }
  return out;
}

if (!fs.existsSync(sourceDir)) {
  console.error(
    `ERROR: Source build directory not found: ${sourceDir}\n` +
      'Run `npm run build:release` and `npm run build:android-web` first.',
  );
  process.exit(1);
}

fs.rmSync(targetDir, { recursive: true, force: true });
const { count, bytes } = copyTree(sourceDir, targetDir);

const synced = walkFiles(targetDir);
const byRel = new Map(synced.map((f) => [f.rel, f.size]));

const indexSize = byRel.get('index.html') ?? 0;
const bundleSize = byRel.get('main.web.bundle') ?? 0;
const wasmFiles = synced.filter((f) => f.rel.endsWith('.wasm') && f.size > 0);
const jsFiles = synced.filter((f) => f.rel.endsWith('.js') && f.size > 0);

const errors = [];
if (indexSize <= 0) errors.push('Missing or empty index.html');
if (bundleSize <= 0) errors.push('Missing or empty main.web.bundle');
if (wasmFiles.length === 0) errors.push('Missing .wasm runtime modules');
if (jsFiles.length === 0) errors.push('Missing .js bundles');

if (errors.length > 0) {
  console.error('ERROR: Android mobile asset sync verification failed:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

const totalKb = (bytes / 1024).toFixed(1);
console.log(
  `Synced ${count} files (${totalKb} KiB) into android/app/src/main/assets/mobile/` +
    `\n  - index.html: ${indexSize} bytes` +
    `\n  - main.web.bundle: ${(bundleSize / 1024).toFixed(1)} KiB` +
    `\n  - wasm modules: ${wasmFiles.length}` +
    `\n  - js bundles: ${jsFiles.length}`,
);
