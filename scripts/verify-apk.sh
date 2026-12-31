#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path-to-release.apk>" >&2
  exit 2
fi

APK_PATH="$1"
if [[ ! -f "$APK_PATH" ]]; then
  echo "ERROR: APK not found: $APK_PATH" >&2
  exit 1
fi

find_build_tool() {
  local tool="$1"
  if command -v "$tool" >/dev/null 2>&1; then
    command -v "$tool"
    return 0
  fi
  local sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk-linux}}"
  local candidate
  candidate="$(find "${sdk_root}/build-tools" -maxdepth 2 -type f -name "$tool" 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -n "$candidate" && -x "$candidate" ]]; then
    echo "$candidate"
    return 0
  fi
  echo "ERROR: Required Android build tool not found: $tool" >&2
  exit 1
}

AAPT2="$(find_build_tool aapt2)"
ZIPALIGN="$(find_build_tool zipalign)"
APKSIGNER="$(find_build_tool apksigner)"

PASS_COUNT=0
FAIL_COUNT=0

pass() {
  echo "[PASS] $1"
  PASS_COUNT=$((PASS_COUNT + 1))
}

fail() {
  echo "[FAIL] $1" >&2
  FAIL_COUNT=$((FAIL_COUNT + 1))
}

echo "=== Verifying Release APK: $APK_PATH ==="
echo "Build tools: aapt2=$AAPT2 | zipalign=$ZIPALIGN | apksigner=$APKSIGNER"

# 1. aapt2 dump badging
BADGING="$("$AAPT2" dump badging "$APK_PATH")"

if grep -q "package: name='com.codeandcafe.blog'" <<<"$BADGING"; then
  pass "Application ID is com.codeandcafe.blog"
else
  fail "Expected package name='com.codeandcafe.blog' in aapt2 badging"
fi

EXPECTED_VERSION_CODE="${EXPECTED_VERSION_CODE:-22}"
EXPECTED_VERSION_NAME="${EXPECTED_VERSION_NAME:-1.2.16}"
if grep -q "versionCode='${EXPECTED_VERSION_CODE}'" <<<"$BADGING" && grep -q "versionName='${EXPECTED_VERSION_NAME}'" <<<"$BADGING"; then
  pass "Version is ${EXPECTED_VERSION_NAME} (versionCode=${EXPECTED_VERSION_CODE})"
else
  fail "Expected versionCode='${EXPECTED_VERSION_CODE}' and versionName='${EXPECTED_VERSION_NAME}'"
fi

if grep -qE "(minSdkVersion|sdkVersion):'26'" <<<"$BADGING" && grep -q "targetSdkVersion:'35'" <<<"$BADGING"; then
  pass "SDK levels match minSdk=26, targetSdk=35"
else
  fail "Expected minSdkVersion:'26' and targetSdkVersion:'35'"
fi

if grep -q "application-label:'Code & Cafe'" <<<"$BADGING"; then
  pass "Application label is 'Code & Cafe'"
else
  fail "Expected application-label:'Code & Cafe'"
fi

if grep -q "application-debuggable" <<<"$BADGING"; then
  fail "APK is debuggable (application-debuggable present)"
else
  pass "APK is non-debuggable release build"
fi

if grep -q "uses-permission: name='android.permission.INTERNET'" <<<"$BADGING" && \
   grep -q "uses-permission: name='android.permission.ACCESS_NETWORK_STATE'" <<<"$BADGING"; then
  pass "Required network permissions present (INTERNET, ACCESS_NETWORK_STATE)"
else
  fail "Missing INTERNET or ACCESS_NETWORK_STATE permission"
fi

if grep -q "application-icon" <<<"$BADGING"; then
  pass "Launcher icons declared in badging"
else
  fail "Missing application-icon declarations in badging"
fi

# Verify adaptive icon resources are compiled into the APK resource table
RESOURCES="$("$AAPT2" dump resources "$APK_PATH")"
if grep -q "mipmap/ic_launcher" <<<"$RESOURCES" && \
   grep -q "mipmap/ic_launcher_round" <<<"$RESOURCES" && \
   grep -q "mipmap/ic_launcher_foreground" <<<"$RESOURCES" && \
   grep -q "drawable/ic_launcher_monochrome" <<<"$RESOURCES"; then
  pass "Adaptive launcher icon resources present (ic_launcher, round, foreground, monochrome)"
else
  fail "Missing adaptive launcher icon entries in APK resources"
fi

# 2. zipalign verification
if "$ZIPALIGN" -c -p 4 "$APK_PATH" >/dev/null 2>&1; then
  pass "zipalign -c -p 4 alignment check passed"
else
  fail "zipalign -c -p 4 alignment check failed"
fi

# 3. apksigner verification (v2+v3 at minSdk 26, plus v1+v2+v3 full-scheme check at minSdk 21)
SIGN_OUT_26="$("$APKSIGNER" verify --verbose --print-certs --min-sdk-version 26 "$APK_PATH" 2>&1)" || {
  echo "$SIGN_OUT_26" >&2
  fail "apksigner verify (--min-sdk-version 26) failed"
}

if grep -q "Verified using v2 scheme (APK Signature Scheme v2): true" <<<"$SIGN_OUT_26" && \
   grep -q "Verified using v3 scheme (APK Signature Scheme v3): true" <<<"$SIGN_OUT_26"; then
  pass "APK signature verified on v2 + v3 schemes (minSdk 26)"
else
  echo "$SIGN_OUT_26" >&2
  fail "APK signature missing v2 or v3 verification at minSdk 26"
fi

SIGN_OUT_21="$("$APKSIGNER" verify --verbose --min-sdk-version 21 "$APK_PATH" 2>&1)" || {
  echo "$SIGN_OUT_21" >&2
  fail "apksigner verify (--min-sdk-version 21) failed"
}

if grep -q "Verified using v1 scheme (JAR signing): true" <<<"$SIGN_OUT_21" && \
   grep -q "Verified using v2 scheme (APK Signature Scheme v2): true" <<<"$SIGN_OUT_21" && \
   grep -q "Verified using v3 scheme (APK Signature Scheme v3): true" <<<"$SIGN_OUT_21"; then
  pass "APK signature verified on v1 + v2 + v3 schemes (minSdk 21 compatibility)"
else
  echo "$SIGN_OUT_21" >&2
  fail "APK signature missing v1, v2, or v3 verification at minSdk 21"
fi

if grep -q "Number of signers: 1" <<<"$SIGN_OUT_26"; then
  pass "Single release signer verified"
else
  fail "Expected exactly 1 signer"
fi

if grep -qiE "Android Debug|CN=Android Debug" <<<"$SIGN_OUT_26"; then
  fail "APK signed with debug certificate"
else
  pass "Release signing certificate is non-debug"
fi

echo "--- Signer Certificates ---"
grep -E "Signer #1 certificate (DN|SHA-256)" <<<"$SIGN_OUT_26" || true

# 4. ZIP contents check
ZIP_LIST="$(unzip -l "$APK_PATH")"

if grep -q "assets/mobile/index.html" <<<"$ZIP_LIST" && \
   grep -qE "assets/mobile/(main\.web\.bundle|static/bundle/main\.[a-f0-9]+\.web\.bundle)" <<<"$ZIP_LIST" && \
   grep -qE "assets/mobile/.*\.wasm" <<<"$ZIP_LIST" && \
   grep -qE "assets/mobile/.*\.js" <<<"$ZIP_LIST"; then
  pass "Offline mobile web assets present (index.html, main.web.bundle, .wasm, .js)"
else
  fail "Missing required offline mobile web assets under assets/mobile/"
fi

if grep -q "assets/mobile/main.lynx.bundle" <<<"$ZIP_LIST"; then
  fail "Unused native main.lynx.bundle found inside APK assets"
else
  pass "Unused main.lynx.bundle excluded from APK assets"
fi

if grep -qiE "\.(jks|keystore|p12|pem|key)$|keystore\.pass|keystore\.properties" <<<"$ZIP_LIST"; then
  fail "Potential keystore or signing secret bundled inside APK"
else
  pass "No keystore or signing secret files in APK archive"
fi

# 5. Extract & scan production API wiring + leak audit
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
unzip -q "$APK_PATH" -d "$TMP_DIR"

WEB_BUNDLE_FILE="$(find "$TMP_DIR/assets/mobile" -maxdepth 3 -type f \( -name 'main.web.bundle' -o -name 'main.*.web.bundle' \) | head -n 1)"
if [[ -n "$WEB_BUNDLE_FILE" ]] && grep -aFq "https://api.codeandcafe.com" "$WEB_BUNDLE_FILE"; then
  pass "Production API URL https://api.codeandcafe.com wired in ${WEB_BUNDLE_FILE#"$TMP_DIR/"}"
else
  fail "Missing https://api.codeandcafe.com in offline mobile web bundle"
fi

if grep -aFq "https://api.codeandcafe.com" "$TMP_DIR"/classes*.dex; then
  pass "Production API URL https://api.codeandcafe.com wired in DEX bytecode"
else
  fail "Missing https://api.codeandcafe.com in DEX bytecode"
fi

if grep -aERq "10\.0\.2\.2:3001|localhost:3001|127\.0\.0\.1:3001" "$TMP_DIR/assets/mobile" "$TMP_DIR"/classes*.dex 2>/dev/null; then
  fail "Dev/emulator API URL (10.0.2.2:3001 / localhost:3001) leaked into release APK"
else
  pass "Zero dev/emulator API URLs in assets or DEX"
fi

if grep -aERq --exclude='*.wasm' "[A-Za-z]:\\\\Users\\\\|/Users/[A-Za-z0-9._-]+/|/home/[A-Za-z0-9._-]+/" "$TMP_DIR/assets/mobile" "$TMP_DIR"/classes*.dex 2>/dev/null; then
  fail "Host filesystem path leaked into APK assets or DEX"
else
  pass "Zero host filesystem paths in app assets or DEX"
fi

if grep -aERq "BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|ANDROID_KEYSTORE_PASSWORD" "$TMP_DIR/assets/mobile" "$TMP_DIR"/classes*.dex 2>/dev/null; then
  fail "Private key or keystore password marker leaked into APK"
else
  pass "Zero private key or keystore password markers in assets or DEX"
fi

echo "=== Verification Summary: ${PASS_COUNT} passed, ${FAIL_COUNT} failed ==="
if [[ "$FAIL_COUNT" -ne 0 ]]; then
  exit 1
fi
