import { base32Decode, base32Encode } from '@gen2/protocol';
import { isDid, publicKeyFromDid } from './did.ts';
import { ed25519Sign, ed25519Verify } from './keypair.ts';
import type { SecretKeyBytes } from './types.ts';

/**
 * Signed profiles (SPEC L-31): an account's human face. Username is
 * not globally unique (no registrar to squat) — the did is identity,
 * the profile is a signed claim "call me X". Newest wins.
 */
export interface ProfileRecord {
  did: string;
  username: string;
  bio?: string;
  updatedAt: number;
  signature: string;
}
export const MAX_PROFILES_PER_MESSAGE = 128;
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,31}$/i;
export function isValidUsername(v: unknown): v is string {
  return typeof v === 'string' && USERNAME_RE.test(v);
}
export function canonicalProfileBytes(r: Omit<ProfileRecord, 'signature'>): Uint8Array {
  return new TextEncoder().encode(
    ['gen2-profile-v1', r.did, r.username, r.bio ?? '', String(r.updatedAt)].join('\n'),
  );
}
export function createProfileRecord(
  input: { did: string; username: string; bio?: string; updatedAt?: number },
  secretKey: SecretKeyBytes,
): ProfileRecord {
  if (!isDid(input.did)) throw new TypeError('invalid did');
  if (!isValidUsername(input.username)) throw new TypeError('invalid username');
  const record: ProfileRecord = {
    did: input.did,
    username: input.username,
    ...(input.bio ? { bio: input.bio.slice(0, 160) } : {}),
    updatedAt: input.updatedAt ?? Date.now(),
    signature: '',
  };
  record.signature = base32Encode(ed25519Sign(canonicalProfileBytes(record), secretKey));
  return record;
}
export function verifyProfileRecord(input: unknown): { ok: true; record: ProfileRecord } | { ok: false; reason: string } {
  if (input === null || typeof input !== 'object') return { ok: false, reason: 'not_an_object' };
  const r = input as Partial<ProfileRecord>;
  if (!isDid(r.did)) return { ok: false, reason: 'invalid_did' };
  if (!isValidUsername(r.username)) return { ok: false, reason: 'invalid_username' };
  if (r.bio !== undefined && (typeof r.bio !== 'string' || r.bio.length > 160)) return { ok: false, reason: 'invalid_bio' };
  if (typeof r.updatedAt !== 'number' || !Number.isFinite(r.updatedAt)) return { ok: false, reason: 'invalid_updated_at' };
  if (typeof r.signature !== 'string') return { ok: false, reason: 'invalid_signature' };
  let sig: Uint8Array;
  try { sig = base32Decode(r.signature); } catch { return { ok: false, reason: 'invalid_signature' }; }
  if (sig.byteLength !== 64) return { ok: false, reason: 'invalid_signature' };
  const record = r as ProfileRecord;
  return ed25519Verify(canonicalProfileBytes(record), sig, publicKeyFromDid(record.did))
    ? { ok: true, record }
    : { ok: false, reason: 'signature_mismatch' };
}
export class ProfileStore {
  private readonly records = new Map<string, ProfileRecord>();
  accept(input: unknown): { accepted: boolean; updated?: boolean; reason?: string } {
    const v = verifyProfileRecord(input);
    if (!v.ok) return { accepted: false, reason: v.reason };
    const existing = this.records.get(v.record.did);
    if (existing && existing.updatedAt >= v.record.updatedAt) {
      return { accepted: true, updated: false };
    }
    if (!existing && this.records.size >= 8192) return { accepted: false, reason: 'store_full' };
    this.records.set(v.record.did, v.record);
    return { accepted: true, updated: true };
  }
  get(did: string): ProfileRecord | undefined { return this.records.get(did); }
  list(): ProfileRecord[] { return [...this.records.values()]; }
}
