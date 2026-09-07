/** DID: a stable, key-derived identifier (did:gen2:). */

import { base32Encode, base32Decode } from '@gen2/protocol';
import type { PublicKeyBytes } from './types.ts';

export const DID_PREFIX = 'did:gen2:';

const DID_REGEXP = /^did:gen2:[a-z2-7]{52}$/;

/** Derive the did from a public key: did:gen2:<base32(pubkey)>. */
export function didFromPublicKey(publicKey: PublicKeyBytes): string {
  if (publicKey.byteLength !== 32) {
    throw new Error('didFromPublicKey: Ed25519 public keys must be 32 bytes');
  }
  return DID_PREFIX + base32Encode(publicKey);
}

/** True if the value is a structurally valid did:gen2 identifier. */
export function isDid(value: unknown): value is string {
  return typeof value === 'string' && DID_REGEXP.test(value);
}

/** Extract the raw public key bytes from a did:gen2 identifier. */
export function publicKeyFromDid(did: string): PublicKeyBytes {
  if (!isDid(did)) throw new Error(`invalid did:gen2: ${did}`);
  return base32Decode(did.slice(DID_PREFIX.length));
}