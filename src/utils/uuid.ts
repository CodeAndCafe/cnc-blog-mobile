let lastUuidV7TimestampMs = 0;
let lastUuidV7Counter = 0;

const UUID_V7_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HEX: string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0'),
);

function fillRandomBytes(bytes: Uint8Array<ArrayBuffer>): void {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
    return;
  }
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
}

export function generateUuidV7(): string {
  const bytes = new Uint8Array(16);
  fillRandomBytes(bytes);

  let nowMs = Date.now();
  if (nowMs > lastUuidV7TimestampMs) {
    lastUuidV7TimestampMs = nowMs;
    lastUuidV7Counter = ((bytes[6] & 0x0f) << 8) | bytes[7];
  } else {
    lastUuidV7Counter = (lastUuidV7Counter + 1) & 0x0fff;
    if (lastUuidV7Counter === 0) {
      lastUuidV7TimestampMs += 1;
    }
    nowMs = lastUuidV7TimestampMs;
  }

  let ts = nowMs;
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = ts & 0xff;
    ts = Math.floor(ts / 256);
  }

  bytes[6] = 0x70 | ((lastUuidV7Counter >> 8) & 0x0f);
  bytes[7] = lastUuidV7Counter & 0xff;
  bytes[8] = 0x80 | (bytes[8] & 0x3f);

  return (
    HEX[bytes[0]] +
    HEX[bytes[1]] +
    HEX[bytes[2]] +
    HEX[bytes[3]] +
    '-' +
    HEX[bytes[4]] +
    HEX[bytes[5]] +
    '-' +
    HEX[bytes[6]] +
    HEX[bytes[7]] +
    '-' +
    HEX[bytes[8]] +
    HEX[bytes[9]] +
    '-' +
    HEX[bytes[10]] +
    HEX[bytes[11]] +
    HEX[bytes[12]] +
    HEX[bytes[13]] +
    HEX[bytes[14]] +
    HEX[bytes[15]]
  );
}

export function isUuidV7(value: string | null | undefined): boolean {
  if (!value) return false;
  return UUID_V7_REGEX.test(value.trim());
}
