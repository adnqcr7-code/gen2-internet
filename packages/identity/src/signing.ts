/** Ed25519 signing + verification (Node crypto backend). */

import type { PublicKeyBytes, SecretKeyBytes, SignatureBytes } from './types.ts';
import { ed25519Sign, ed25519Verify } from './keypair.ts';

/** Sign content bytes; returns a 64-byte Ed25519 signature. */
export async function signContent(
  bytes: Uint8Array,
  secretKey: SecretKeyBytes,
): Promise<SignatureBytes> {
  return ed25519Sign(bytes, secretKey);
}

/** Verify a signature against content bytes and a public key (async API). */
export async function verifySignature(
  bytes: Uint8Array,
  signature: SignatureBytes,
  publicKey: PublicKeyBytes,
): Promise<boolean> {
  return ed25519Verify(bytes, signature, publicKey);
}