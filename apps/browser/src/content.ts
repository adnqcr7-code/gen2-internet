/**
 * Content helpers for the GEN2 browser client.
 *
 * Self-contained on purpose: the browser ships with zero workspace
 * dependencies, so SHA-256 comes from WebCrypto and base32/CID logic is
 * implemented here to exactly match @gen2/protocol
 * (lowercase RFC 4648 alphabet, `g2` + 52 chars).
 */

const B32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const CID_PREFIX = 'g2';
const CID_REGEXP = /^g2[a-z2-7]{52}$/;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** SHA-256 digest via WebCrypto. */
export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  return new Uint8Array(digest);
}

/** RFC 4648 base32 encoding, lowercase, no padding. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += B32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

/** Decode lowercase base32 (optional padding) back to bytes. */
export function base32Decode(input: string): Uint8Array {
  const clean = input.toLowerCase().replace(/=+$/, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error(`Invalid base32 character: '${ch}'`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** Compute the canonical content ID for a byte payload. */
export async function computeContentId(bytes: Uint8Array): Promise<string> {
  return CID_PREFIX + base32Encode(await sha256(bytes));
}

/** True if the value is a structurally valid GEN2 content ID. */
export function isContentId(value: unknown): value is string {
  return typeof value === 'string' && CID_REGEXP.test(value);
}

/** Re-hash fetched bytes and compare against the expected cid. */
export async function verifyBytesAgainstCid(
  bytes: Uint8Array,
  expectedCid: string,
): Promise<boolean> {
  if (!isContentId(expectedCid)) return false;
  return (await computeContentId(bytes)) === expectedCid;
}

export function encodeText(text: string): Uint8Array {
  return textEncoder.encode(text);
}

export function decodeText(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

/** Heuristic: is this payload plausibly human-readable text? */
export function looksLikeText(bytes: Uint8Array, sample = 2048): boolean {
  const n = Math.min(bytes.length, sample);
  if (n === 0) return true;
  let suspicious = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i] as number;
    if (b === 9 || b === 10 || b === 13) continue;
    if (b < 32 || b === 127) {
      suspicious++;
      if (suspicious > n * 0.05) return false;
    }
  }
  return true;
}

/** Base64 for embedding binary inside signed JSON envelopes. */
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** Inverse of toBase64. Throws on malformed input. */
export function fromBase64(input: string): Uint8Array {
  const bin = atob(input);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Compact byte-size label, e.g. 42 B, 1.5 KiB, 3.0 MiB. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  if (n < 1024) return `${n} B`;
  const units = ['KiB', 'MiB', 'GiB'];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v.toFixed(1)} ${units[u]}`;
}
