import { createHash, createHmac } from 'node:crypto';

const HASH = 'sha256';
export const DIGEST_BYTES = 32;

/** SHA-256 digest of the given bytes. Deterministic and canonical. */
export function sha256(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(createHash(HASH).update(bytes).digest());
}

/** Hex-encoded SHA-256 digest. Useful for debugging and logging. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash(HASH).update(bytes).digest('hex');
}

/** Keyed digest (currently HMAC-SHA256). Never use for content addressing. */
export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  return new Uint8Array(createHmac('sha256', key).update(message).digest());
}

/** Constant-time comparison of two byte arrays. Use for secrets, not content IDs. */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}