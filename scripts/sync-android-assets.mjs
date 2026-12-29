#!/usr/bin/env node
/**
 * Mirrors `dist-android-web/` into `android/app/src/main/assets/mobile/`
 * for offline WebViewAssetLoader serving (`https://codeandcafe.com/_mobile/`).
 *
 * Excludes native-only `main.lynx.bundle` and source maps (`*.map`), asserts
 * critical runtime assets (`index.html`, `main.web.bundle`, single `.wasm`)
 * are present, rejects dead chunks (`web-core-markup-encoder`, `xmarkdown-deps`,
 * `legacy-wasm-js`), and verifies 100% SHA-256 parity across all synced files.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');

const sourceDir = path.join(mobileRoot, 'dist-android-web');
const targetDir = path.join(mobileRoot, 'android', 'app', 'src', 'main', 'assets', 'mobile');

const FORBIDDEN_DEAD_CHUNKS = [
  'xmarkdown-deps',
  'legacy-wasm-js',
];
const MAX_MARKUP_ENCODER_STUB_BYTES = 2048;

function shouldSkip(entryName) {
  if (entryName === 'main.lynx.bundle') return true;
  if (entryName.endsWith('.map')) return true;
  return false;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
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

function walkFiles(dir, base = dir, applySkip = false) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (applySkip && shouldSkip(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, base, applySkip));
    } else if (entry.isFile()) {
      out.push({
        rel: path.relative(base, full).replace(/\\/g, '/'),
        full,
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

const sourceFiles = walkFiles(sourceDir, sourceDir, true);
const synced = walkFiles(targetDir, targetDir, false);
const byRel = new Map(synced.map((f) => [f.rel, f]));

const indexSize = byRel.get('index.html')?.size ?? 0;
const webBundles = synced.filter((f) => f.rel.endsWith('.web.bundle') && f.size > 0);
const primaryBundle = webBundles[0];
const bundleSize = primaryBundle?.size ?? 0;
const wasmFiles = synced.filter((f) => f.rel.endsWith('.wasm') && f.size > 0);
const jsFiles = synced.filter((f) => f.rel.endsWith('.js') && f.size > 0);

const errors = [];
if (indexSize <= 0) errors.push('Missing or empty index.html');
if (webBundles.length !== 1 || bundleSize <= 0) {
  errors.push(`Expected exactly 1 non-empty .web.bundle, found ${webBundles.length}`);
}
if (wasmFiles.length !== 1) {
  errors.push(`Expected exactly 1 active .wasm runtime module, found ${wasmFiles.length}`);
}
if (jsFiles.length === 0) errors.push('Missing .js bundles');

for (const file of synced) {
  for (const forbidden of FORBIDDEN_DEAD_CHUNKS) {
    if (file.rel.includes(forbidden)) {
      errors.push(`Dead chunk leaked into mobile assets: ${file.rel}`);
    }
  }
  if (file.rel.includes('web-core-markup-encoder') && file.size > MAX_MARKUP_ENCODER_STUB_BYTES) {
    errors.push(
      `Real markup encoder leaked (${file.rel}: ${file.size} bytes > ${MAX_MARKUP_ENCODER_STUB_BYTES} B stub limit)`,
    );
  }
}

let verifiedHashes = 0;
if (sourceFiles.length !== synced.length) {
  errors.push(
    `File count mismatch between dist-android-web (${sourceFiles.length}) and assets/mobile (${synced.length})`,
  );
} else {
  for (const srcFile of sourceFiles) {
    const dstFile = byRel.get(srcFile.rel);
    if (!dstFile) {
      errors.push(`Missing synced asset: ${srcFile.rel}`);
      continue;
    }
    if (sha256File(srcFile.full) !== sha256File(dstFile.full)) {
      errors.push(`SHA-256 mismatch for ${srcFile.rel}`);
      continue;
    }
    verifiedHashes += 1;
  }
}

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
    `\n  - web bundle: ${primaryBundle.rel} (${(bundleSize / 1024).toFixed(1)} KiB)` +
    `\n  - wasm modules: ${wasmFiles.length} (${wasmFiles.map((f) => `${f.rel} ${(f.size / 1024).toFixed(1)} KiB`).join(', ')})` +
    `\n  - js bundles: ${jsFiles.length}` +
    `\n  - sha256 parity: ${verifiedHashes}/${sourceFiles.length} verified`,
);
