/**
 * Browser identity: self-sovereign Ed25519 keys via WebCrypto.
 *
 * Keys never leave the device: the private JWK stays in localStorage and
 * only signatures + the derived `did:gen2:` travel with published content.
 * If the browser cannot do Ed25519 (older engines), signing gracefully
 * reports `unsupported` and the UI publishes unsigned content instead.
 */

import { base32Decode, base32Encode } from './content.ts';
import { isDid } from './security.ts';

export const DID_PREFIX = 'did:gen2:';

const IDENTITY_KEY = 'gen2.browser.identities.v1';

export interface StoredIdentity {
  did: string;
  label: string;
  /** Exported private JWK (kept local-only). */
  privateJwk: JsonWebKey;
  /** Exported public JWK (shareable). */
  publicJwk: JsonWebKey;
  createdAt: number;
}

function readStored(): StoredIdentity[] {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredIdentity[];
    return Array.isArray(parsed) ? parsed.filter(p => typeof p.did === 'string') : [];
  } catch {
    return [];
  }
}

function writeStored(list: StoredIdentity[]): void {
  try {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(list));
  } catch {
    // Ignore persistence failures.
  }
}

/** Is Ed25519 available in this browser's WebCrypto? */
export async function ed25519Supported(): Promise<boolean> {
  try {
    const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
      'sign',
      'verify',
    ]);
    return pair.privateKey !== null && pair.privateKey !== undefined;
  } catch {
    return false;
  }
}

/** Derive did:gen2:<base32(rawPubkey)> — must match packages/identity. */
export function didFromRawPublicKey(raw: Uint8Array): string {
  if (raw.byteLength !== 32) throw new Error('Ed25519 public keys must be 32 bytes');
  return DID_PREFIX + base32Encode(raw);
}

/** Extract raw public key bytes from a did:gen2 identifier. */
export function rawPublicKeyFromDid(did: string): Uint8Array {
  if (!isDid(did)) throw new Error(`invalid did:gen2: ${did}`);
  return base32Decode(did.slice(DID_PREFIX.length));
}

/** Generate a fresh identity (throws when Ed25519 is unsupported). */
export async function generateIdentity(label: string): Promise<StoredIdentity> {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ]);
  if (!pair.privateKey) throw new Error('Ed25519 key generation failed');
  const [rawPub, privateJwk, publicJwk] = await Promise.all([
    crypto.subtle.exportKey('raw', pair.publicKey),
    crypto.subtle.exportKey('jwk', pair.privateKey),
    crypto.subtle.exportKey('jwk', pair.publicKey),
  ]);
  const identity: StoredIdentity = {
    did: didFromRawPublicKey(new Uint8Array(rawPub)),
    label: label.trim() || 'anonymous',
    privateJwk,
    publicJwk,
    createdAt: Date.now(),
  };
  const list = readStored();
  writeStored([identity, ...list.filter(i => i.did !== identity.did)]);
  return identity;
}

export function listIdentities(): StoredIdentity[] {
  return readStored();
}

export function removeIdentity(did: string): void {
  writeStored(readStored().filter(i => i.did !== did));
}

/** Sign bytes with a stored identity's private key. */
export async function signWithIdentity(
  identity: StoredIdentity,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'jwk',
    identity.privateJwk,
    { name: 'Ed25519' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    'Ed25519',
    key,
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  return new Uint8Array(sig);
}

/** Verify `signature` over `bytes` for the given did. False on any failure. */
export async function verifyForDid(
  did: string,
  bytes: Uint8Array,
  signature: Uint8Array,
): Promise<boolean> {
  try {
    const raw = rawPublicKeyFromDid(did);
    const key = await crypto.subtle.importKey(
      'raw',
      raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      signature.buffer.slice(
        signature.byteOffset,
        signature.byteOffset + signature.byteLength,
      ) as ArrayBuffer,
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
  } catch {
    return false;
  }
}
