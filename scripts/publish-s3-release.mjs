#!/usr/bin/env node
/**
 * Publishes the signed Code & Cafe Blog Android release APK and `latest.json`
 * manifest to SeaweedFS / S3-compatible object storage (`https://s3.codeandcafe.com`)
 * using zero external dependencies (Node built-in `node:crypto` + `fetch`).
 *
 * AWS SigV4 path-style signing sends an explicit `User-Agent` and intentionally
 * excludes `user-agent` from `SignedHeaders` for Cloudflare WAF compatibility.
 *
 * Usage:
 *   node scripts/publish-s3-release.mjs --dry-run
 *   node scripts/publish-s3-release.mjs --ensure-bucket
 *   node scripts/publish-s3-release.mjs --changelog-file path/to/changelog.json
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILE_ROOT = path.resolve(__dirname, '..');

const USER_AGENT = 'cnc-blog-api/1.0';
const AWS_EMPTY_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const DEFAULT_S3_ENDPOINT = 'https://s3.codeandcafe.com';
const DEFAULT_S3_PUBLIC_URL = 'https://s3.codeandcafe.com';
const DEFAULT_S3_BUCKET = 'cnc-blog';
const DEFAULT_S3_KEY_PREFIX = 'releases/android';
const DEFAULT_S3_REGION = 'us-east-1';
const DEFAULT_S3_ENV_FILE = path.join(os.homedir(), '.secrets', 's3-release.env');
const DEFAULT_SIGNER_SHA256 =
  '97ec485240d2156ff3c6ae3cbef002cc3cd5f86c9f00868ace04414db22dfa04';

const APK_CONTENT_TYPE = 'application/vnd.android.package-archive';
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
const CACHE_CONTROL_IMMUTABLE = 'public, max-age=31536000, immutable';
const CACHE_CONTROL_MUTABLE = 'public, max-age=300';

const DEFAULT_CHANGELOG = {
  vi: [
    'Phát hành bản cập nhật mới nhất cho ứng dụng Android Code & Cafe với tối ưu hiệu năng, giao diện Liquid Glass 14 theme sáng/tối và chat realtime ổn định.',
  ],
  en: [
    'Published the latest Code & Cafe Android release with performance improvements, 14 synced Liquid Glass light/dark themes, and realtime Messenger reliability.',
  ],
  ja: [
    'Code & Cafe Android アプリの最新リリースを公開しました。パフォーマンス改善、14 種の Liquid Glass テーマ同期、リアルタイム Messenger の安定性を向上しています。',
  ],
};

export function parseEnvFileContent(text) {
  const out = {};
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

export function loadS3EnvDefaults(envFilePath = process.env.S3_ENV_FILE || DEFAULT_S3_ENV_FILE) {
  if (!envFilePath || !fs.existsSync(envFilePath)) {
    return false;
  }
  const parsed = parseEnvFileContent(fs.readFileSync(envFilePath, 'utf8'));
  for (const [k, v] of Object.entries(parsed)) {
    if (!process.env[k] && v) {
      process.env[k] = v;
    }
  }
  return true;
}

export function awsUriEncode(input, encodeSlash = true) {
  let out = '';
  const bytes = Buffer.from(String(input), 'utf8');
  for (const b of bytes) {
    const isUnreserved =
      (b >= 0x41 && b <= 0x5a) ||
      (b >= 0x61 && b <= 0x7a) ||
      (b >= 0x30 && b <= 0x39) ||
      b === 0x2d ||
      b === 0x5f ||
      b === 0x2e ||
      b === 0x7e;
    if (isUnreserved || (!encodeSlash && b === 0x2f)) {
      out += String.fromCharCode(b);
    } else {
      out += `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out;
}

export function sha256Hex(data) {
  if (!data || data.length === 0) return AWS_EMPTY_SHA256;
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, msg) {
  return crypto.createHmac('sha256', key).update(msg, 'utf8').digest();
}

function parseEndpoint(endpoint) {
  const parsed = new URL(endpoint);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`S3_ENDPOINT must use http:// or https:// (${endpoint})`);
  }
  const isDefaultPort =
    (parsed.protocol === 'http:' && parsed.port === '80') ||
    (parsed.protocol === 'https:' && parsed.port === '443');
  const hostHeader =
    parsed.port && !isDefaultPort ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  const basePath = parsed.pathname.replace(/\/+$/, '');
  return { origin: `${parsed.protocol}//${hostHeader}`, hostHeader, basePath };
}

function buildPathStyleUri(basePath, bucket, key = '') {
  const encodedBucket = awsUriEncode(bucket, true);
  const trimmedKey = String(key).replace(/^\/+/, '');
  const suffix = trimmedKey
    ? `/${encodedBucket}/${awsUriEncode(trimmedKey, false)}`
    : `/${encodedBucket}`;
  return basePath ? `${basePath}${suffix}` : suffix;
}

function signS3Request({
  endpoint,
  region,
  accessKeyId,
  secretAccessKey,
  method,
  bucket,
  key = '',
  payload = Buffer.alloc(0),
  contentType = '',
  cacheControl = '',
  contentDisposition = '',
  now = new Date(),
}) {
  const { origin, hostHeader, basePath } = parseEndpoint(endpoint);
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(payload);
  const canonicalUri = buildPathStyleUri(basePath, bucket, key);
  const url = `${origin}${canonicalUri}`;

  const canonicalEntries = [];
  if (cacheControl) canonicalEntries.push(['cache-control', cacheControl]);
  if (contentDisposition) canonicalEntries.push(['content-disposition', contentDisposition]);
  if (contentType) canonicalEntries.push(['content-type', contentType]);
  canonicalEntries.push(['host', hostHeader]);
  canonicalEntries.push(['x-amz-content-sha256', payloadHash]);
  canonicalEntries.push(['x-amz-date', amzDate]);
  canonicalEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const canonicalHeaders = canonicalEntries.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = canonicalEntries.map(([k]) => k).join(';');
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(Buffer.from(canonicalRequest, 'utf8')),
  ].join('\n');

  const kDate = hmacSha256(Buffer.from(`AWS4${secretAccessKey}`, 'utf8'), dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  const headers = {
    'User-Agent': USER_AGENT,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization:
      `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (contentType) headers['Content-Type'] = contentType;
  if (cacheControl) headers['Cache-Control'] = cacheControl;
  if (contentDisposition) headers['Content-Disposition'] = contentDisposition;

  return { url, headers };
}

function parseBuildGradleMetadata(gradleText) {
  const matchStr = (name) => {
    const m = gradleText.match(new RegExp(`${name}\\s*=\\s*"([^"]+)"`));
    return m ? m[1].trim() : '';
  };
  const matchInt = (name) => {
    const m = gradleText.match(new RegExp(`${name}\\s*=\\s*(\\d+)`));
    return m ? Number.parseInt(m[1], 10) : 0;
  };
  return {
    packageId: matchStr('applicationId') || 'com.codeandcafe.blog',
    versionName: matchStr('versionName') || '1.0.0',
    versionCode: matchInt('versionCode') || 1,
    minSdk: matchInt('minSdk') || 26,
    targetSdk: matchInt('targetSdk') || 35,
  };
}

function parseCliArgs(argv) {
  const opts = {
    dryRun: false,
    ensureBucket: false,
    apkPath: '',
    manifestOut: '',
    changelogFile: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--ensure-bucket') opts.ensureBucket = true;
    else if (arg === '--apk' && argv[i + 1]) opts.apkPath = argv[++i];
    else if (arg === '--manifest-out' && argv[i + 1]) opts.manifestOut = argv[++i];
    else if (arg === '--changelog-file' && argv[i + 1]) opts.changelogFile = argv[++i];
    else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/publish-s3-release.mjs [options]',
          '',
          'Options:',
          '  --dry-run                Generate release/latest.json locally without uploading',
          '  --ensure-bucket          Ensure bucket exists before uploading objects',
          '  --apk <path>             Path to signed APK (default: release/codeandcafe-v<ver>-release.apk)',
          '  --manifest-out <path>    Local output path for latest.json (default: release/latest.json)',
          '  --changelog-file <path>  JSON file with { "vi": [...], "en": [...], "ja": [...] }',
          '',
          `Auto-loads S3 credentials from ${DEFAULT_S3_ENV_FILE} (or S3_ENV_FILE) when env vars are unset.`,
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }
  return opts;
}

async function s3Request(cfg) {
  const signed = signS3Request(cfg);
  const init = {
    method: cfg.method.toUpperCase(),
    headers: signed.headers,
    redirect: 'manual',
  };
  if (cfg.method.toUpperCase() === 'PUT' && cfg.payload && cfg.payload.length > 0) {
    init.body = cfg.payload;
  }
  return fetch(signed.url, init);
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const gradlePath = path.join(MOBILE_ROOT, 'android', 'app', 'build.gradle.kts');
  const gradleMeta = parseBuildGradleMetadata(fs.readFileSync(gradlePath, 'utf8'));

  const fileName = `codeandcafe-v${gradleMeta.versionName}-release.apk`;
  const apkPath = opts.apkPath
    ? path.resolve(opts.apkPath)
    : path.join(MOBILE_ROOT, 'release', fileName);
  if (!fs.existsSync(apkPath)) {
    throw new Error(`Signed release APK not found: ${apkPath}`);
  }

  let changelog = DEFAULT_CHANGELOG;
  if (opts.changelogFile) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(opts.changelogFile), 'utf8'));
    if (raw && typeof raw === 'object' && Array.isArray(raw.vi)) {
      changelog = {
        vi: raw.vi,
        en: Array.isArray(raw.en) ? raw.en : raw.vi,
        ja: Array.isArray(raw.ja) ? raw.ja : raw.vi,
      };
    }
  }

  const apkBuffer = fs.readFileSync(apkPath);
  const sizeBytes = apkBuffer.length;
  const sha256 = sha256Hex(apkBuffer);
  const endpoint = (process.env.S3_ENDPOINT || DEFAULT_S3_ENDPOINT).trim().replace(/\/+$/, '');
  const publicBaseUrl = (process.env.S3_PUBLIC_URL || DEFAULT_S3_PUBLIC_URL).trim().replace(/\/+$/, '');
  const bucket = (process.env.S3_BUCKET || DEFAULT_S3_BUCKET).trim().replace(/^\/+|\/+$/g, '');
  const keyPrefix = (process.env.S3_KEY_PREFIX || DEFAULT_S3_KEY_PREFIX).trim().replace(/^\/+|\/+$/g, '');
  const region = (process.env.S3_REGION || DEFAULT_S3_REGION).trim();

  const publishedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const releaseDate = publishedAt.slice(0, 10);
  const versionedKey = `${keyPrefix}/${fileName}`;
  const latestKey = `${keyPrefix}/codeandcafe-latest.apk`;
  const manifestKey = `${keyPrefix}/latest.json`;

  const downloadUrl = `${publicBaseUrl}/${bucket}/${versionedKey}`;
  const latestUrl = `${publicBaseUrl}/${bucket}/${latestKey}`;
  const manifestUrl = `${publicBaseUrl}/${bucket}/${manifestKey}`;

  const manifest = {
    appName: 'Code & Cafe',
    packageId: gradleMeta.packageId,
    version: gradleMeta.versionName,
    versionName: gradleMeta.versionName,
    versionCode: gradleMeta.versionCode,
    releaseDate,
    publishedAt,
    fileName,
    downloadUrl,
    latestUrl,
    sizeBytes,
    sha256,
    signerSha256: DEFAULT_SIGNER_SHA256,
    minSdk: gradleMeta.minSdk,
    targetSdk: gradleMeta.targetSdk,
    minAndroid: 'Android 8.0+',
    signingSchemes: ['v1', 'v2', 'v3'],
    changelog,
  };

  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  if (/[\u2013\u2014]/.test(manifestJson)) {
    throw new Error('Disallowed en-dash or em-dash found in manifest JSON.');
  }

  const manifestOutPath = opts.manifestOut
    ? path.resolve(opts.manifestOut)
    : path.join(MOBILE_ROOT, 'release', 'latest.json');
  fs.mkdirSync(path.dirname(manifestOutPath), { recursive: true });
  fs.writeFileSync(manifestOutPath, manifestJson, 'utf8');

  const disposition = `attachment; filename="${fileName}"`;
  const uploadPlan = [
    {
      key: versionedKey,
      publicUrl: downloadUrl,
      contentType: APK_CONTENT_TYPE,
      cacheControl: CACHE_CONTROL_IMMUTABLE,
      contentDisposition: disposition,
      body: apkBuffer,
    },
    {
      key: latestKey,
      publicUrl: latestUrl,
      contentType: APK_CONTENT_TYPE,
      cacheControl: CACHE_CONTROL_MUTABLE,
      contentDisposition: disposition,
      body: apkBuffer,
    },
    {
      key: manifestKey,
      publicUrl: manifestUrl,
      contentType: JSON_CONTENT_TYPE,
      cacheControl: CACHE_CONTROL_MUTABLE,
      contentDisposition: '',
      body: Buffer.from(manifestJson, 'utf8'),
    },
  ];

  console.log(`Generated manifest: ${manifestOutPath}`);
  console.log(
    `Release: ${manifest.appName} v${manifest.versionName} (code=${manifest.versionCode}) | size=${sizeBytes} B | sha256=${sha256}`,
  );
  if (opts.dryRun) {
    console.log('[dry-run] Skipping live S3 upload.');
    return;
  }

  if (!process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) {
    loadS3EnvDefaults();
  }
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      `Missing S3_ACCESS_KEY_ID or S3_SECRET_ACCESS_KEY (set env vars or populate ${DEFAULT_S3_ENV_FILE}).`,
    );
  }

  const s3Cfg = { endpoint, region, accessKeyId, secretAccessKey, bucket };
  if (opts.ensureBucket) {
    const headRes = await s3Request({ ...s3Cfg, method: 'HEAD', key: '' });
    if (headRes.status === 404) {
      const putRes = await s3Request({ ...s3Cfg, method: 'PUT', key: '' });
      if (putRes.status !== 200 && putRes.status !== 204 && putRes.status !== 409) {
        throw new Error(`PUT bucket '${bucket}' failed: HTTP ${putRes.status}`);
      }
    }
  }

  for (const item of uploadPlan) {
    const res = await s3Request({
      ...s3Cfg,
      method: 'PUT',
      key: item.key,
      payload: item.body,
      contentType: item.contentType,
      cacheControl: item.cacheControl,
      contentDisposition: item.contentDisposition,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`PUT ${item.key} failed: HTTP ${res.status}`);
    }
    console.log(`[s3] Uploaded ${item.key} (${item.body.length} B) -> HTTP ${res.status}`);
  }

  for (const item of uploadPlan) {
    const res = await fetch(item.publicUrl, {
      method: 'GET',
      headers: { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'identity' },
    });
    const gotBuf = Buffer.from(await res.arrayBuffer());
    const gotSha = sha256Hex(gotBuf);
    const expectedSha = sha256Hex(item.body);
    if (!res.ok || gotSha !== expectedSha || gotBuf.length !== item.body.length) {
      throw new Error(
        `Verify GET ${item.publicUrl} failed: HTTP ${res.status}, size=${gotBuf.length}/${item.body.length}, shaMatch=${gotSha === expectedSha}`,
      );
    }
    console.log(`[verify] GET ${item.publicUrl} -> HTTP ${res.status} (${gotBuf.length} B, sha256 verified)`);
  }
  console.log('[done] Code & Cafe Blog S3 Android release published and verified.');
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  main().catch((err) => {
    console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
