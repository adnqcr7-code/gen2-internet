/** Identity helpers: creating identities and signing contents. */

import type { Identity, PublicKeyBytes, SecretKeyBytes, SignedContent } from './types.ts';
import { didFromPublicKey } from './did.ts';
import { generateKeyPair } from './keypair.ts';
import { signContent } from './signing.ts';

/** Create a brand-new identity backed by a fresh Ed25519 keypair. */
export async function createIdentity(label?: string): Promise<Identity & { secretKey: SecretKeyBytes }> {
  const keyPair = await generateKeyPair();
  return { ...identityFromPublicKey(keyPair.publicKey, label), secretKey: keyPair.secretKey };
}

/** Reconstruct an identity object from a raw public key (no secret material). */
export function identityFromPublicKey(publicKey: PublicKeyBytes, label?: string): Identity {
  return { did: didFromPublicKey(publicKey), publicKey: publicKey.slice(), label };
}

/** Sign raw content bytes, producing a SignedContent envelope. */
export async function signByteContent(
  bytes: Uint8Array,
  identity: Identity,
  secretKey: SecretKeyBytes,
): Promise<SignedContent> {
  const signature = await signContent(bytes, secretKey);
  return { bytes: bytes.slice(), did: identity.did, signature };
}