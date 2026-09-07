/** Ed25519 key handling via node:crypto. */

import {
  generateKeyPairSync,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';
import type { PublicKeyBytes, SecretKeyBytes, SignatureBytes } from './types.ts';

export interface KeyPair {
  publicKey: PublicKeyBytes;
  secretKey: SecretKeyBytes;
}

const PKCS8_HEADER_LEN = 16; // Ed25519 PKCS#8 = 16-byte header + 32-byte seed
// Ed25519 SPKI prefix (DER), followed by the 32-byte raw public key.
const SPKI_PREFIX = new Uint8Array([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
]);

/** Raw public key -> KeyObject for verification. */
export function publicKeyToKeyObject(raw: PublicKeyBytes): KeyObject {
  if (raw.byteLength !== 32) throw new Error('Ed25519 public key must be 32 bytes');
  const spki = new Uint8Array(SPKI_PREFIX.byteLength + 32);
  spki.set(SPKI_PREFIX, 0);
  spki.set(raw, SPKI_PREFIX.byteLength);
  return createPublicKey({ key: Buffer.from(spki), format: 'der', type: 'spki' }) as KeyObject;
}

/** Raw secret seed (32 bytes) -> KeyObject for signing. */
export function secretKeyToKeyObject(secretKey: SecretKeyBytes): KeyObject {
  const seed = secretKey.byteLength >= 32 ? secretKey.subarray(0, 32) : secretKey;
  const pkcs8 = new Uint8Array(PKCS8_HEADER_LEN + 32);
  pkcs8.set(
    new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]),
    0,
  );
  if (seed.byteLength !== 32) throw new Error('Ed25519 seed must be 32 bytes');
  pkcs8.set(seed, PKCS8_HEADER_LEN);
  return createPrivateKey({ key: Buffer.from(pkcs8), format: 'der', type: 'pkcs8' }) as KeyObject;
}

/** Generate a fresh Ed25519 keypair. secretKey = raw 32-byte seed. */
export function generateKeyPair(): KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'der' }) as Buffer;
  return {
    publicKey: new Uint8Array(spki.subarray(spki.byteLength - 32)),
    secretKey: new Uint8Array(pkcs8.subarray(PKCS8_HEADER_LEN)),
  };
}

/** Sign content bytes; returns a 64-byte Ed25519 signature. */
export function ed25519Sign(bytes: Uint8Array, secretKey: SecretKeyBytes): SignatureBytes {
  const key = secretKeyToKeyObject(secretKey);
  const sig = sign(null, Buffer.from(bytes), key) as Buffer;
  return new Uint8Array(sig);
}

/** Verify an Ed25519 signature against content bytes + raw public key. */
export function ed25519Verify(
  bytes: Uint8Array,
  signature: SignatureBytes,
  publicKey: PublicKeyBytes,
): boolean {
  try {
    return verify(
      null,
      Buffer.from(bytes),
      publicKeyToKeyObject(publicKey),
      Buffer.from(signature),
    );
  } catch {
    return false;
  }
}