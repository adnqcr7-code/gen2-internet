import { sha256 } from './crypto/hash.ts';

/** Content identifier: opaque branded string, stable and content-addressed. */
export type ContentId = string & { readonly __brand: 'ContentId' };

const CID_PREFIX = 'g2';
const CID_BASE32_LEN = 52; // 32 bytes -> ceil(32*8/5) = 52 base32 chars
const CID_REGEXP = new RegExp(
  `^${CID_PREFIX}[a-z2-7]{${CID_BASE32_LEN}}$`,
);

const B32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/** Compute the canonical content ID for a byte payload. Deterministic. */
export function computeContentId(bytes: Uint8Array): ContentId {
  const digest = sha256(bytes); // 32 bytes
  return (CID_PREFIX + base32Encode(digest)) as ContentId;
}

/** True if the value is a structurally valid GEN2 content ID. */
export function isContentId(value: unknown): value is ContentId {
  return typeof value === 'string' && CID_REGEXP.test(value);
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

/** Decode base32 (lowercase, optional padding) back to bytes. */
export function base32Decode(input: string): Uint8Array {
  const clean = input.toLowerCase().replace(/=+$/, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error(`Invalid base32 character: '${ch}'`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}