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

/**
 * GEN2 account (SPEC L-31): username + password IS the account.
 * The key is derived from them (PBKDF2, 600k rounds) — same username
 * and password on any device = same account. No server holds it,
 * nobody can reset it, a weak password can be guessed: use a strong one.
 */
export async function accountIdentity(
  username: string,
  password: string,
): Promise<StoredIdentity> {
  const name = username.trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,31}$/i.test(name)) {
    throw new Error('Username: 2-32 letters, numbers, . _ -');
  }
  if (password.length < 8) throw new Error('Password needs 8+ characters. Longer is safer.');
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const seed = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: enc.encode(`gen2-account-v1:${name.toLowerCase()}`),
        iterations: 600_000,
        hash: 'SHA-256',
      },
      base,
      256,
    ),
  );
  // Ed25519 PKCS8 wrapper around the 32-byte seed.
  const pkcs8 = new Uint8Array([
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70,
    0x04, 0x22, 0x04, 0x20, ...seed,
  ]);
  const privateKey = await crypto.subtle.importKey(
    'pkcs8', pkcs8.buffer as ArrayBuffer, { name: 'Ed25519' }, true, ['sign'],
  );
  const privateJwk = await crypto.subtle.exportKey('jwk', privateKey);
  const x = privateJwk.x;
  if (!x) throw new Error('account key derivation failed');
  const rawPub = Uint8Array.from(
    atob(x.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0),
  );
  const identity: StoredIdentity = {
    did: didFromRawPublicKey(rawPub),
    label: name,
    privateJwk,
    publicJwk: { kty: 'OKP', crv: 'Ed25519', x },
    createdAt: Date.now(),
  };
  const list = readStored();
  writeStored([identity, ...list.filter(i => i.did !== identity.did)]);
  return identity;
}
