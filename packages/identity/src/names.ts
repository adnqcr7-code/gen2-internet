import { base32Decode, base32Encode, isContentId } from '@gen2/protocol';
import { isDid, publicKeyFromDid } from './did.ts';
import { ed25519Sign, ed25519Verify } from './keypair.ts';
import type { SecretKeyBytes } from './types.ts';

/**
 * Signed names (SPEC.md L-16): mutable pointers to immutable content.
 *
 * A cid never changes, so a site that updates gets a new cid every time.
 * A name record fixes that: the owner of a did signs
 * "name -> cid, sequence N", and anyone can verify the signature against
 * the did itself — no registry, no registrar, nobody to ask permission.
 *
 * Names are scoped to their owner: the address is `<did>/<name>`, so two
 * people can both have a "blog" without colliding or squatting. Sequence
 * numbers only move forward, which stops replaying an old record to roll
 * a name back to old content.
 */

export interface NameRecord {
  /** Human label, e.g. "blog". Scoped to `did`, not global. */
  name: string;
  /** Owner identity; the signature must verify against this did. */
  did: string;
  /** Content the name currently points at. */
  cid: string;
  /** Monotonic version; higher wins, lower is a replay. */
  seq: number;
  /** Owner-claimed update time (ms epoch). Informational only. */
  updatedAt: number;
  /** Ed25519 signature over canonicalNameBytes, base32-encoded. */
  signature: string;
}

const NAME_RE = /^[a-z0-9][a-z0-9-_]{0,63}$/;
/** Max name records carried in one gossip message. */
export const MAX_NAMES_PER_MESSAGE = 128;

export function isValidName(value: unknown): value is string {
  return typeof value === 'string' && NAME_RE.test(value);
}

/** The exact bytes a name record's signature covers. */
export function canonicalNameBytes(
  record: Pick<NameRecord, 'name' | 'did' | 'cid' | 'seq' | 'updatedAt'>,
): Uint8Array {
  return new TextEncoder().encode(
    [
      'gen2-name-v1',
      record.did,
      record.name,
      record.cid,
      String(record.seq),
      String(record.updatedAt),
    ].join('\n'),
  );
}

/** Create + sign a name record with the owner's secret key. */
export function createNameRecord(
  input: { name: string; did: string; cid: string; seq: number; updatedAt?: number },
  secretKey: SecretKeyBytes,
): NameRecord {
  if (!isValidName(input.name)) throw new TypeError(`invalid name: ${input.name}`);
  if (!isDid(input.did)) throw new TypeError(`invalid did: ${input.did}`);
  if (!isContentId(input.cid)) throw new TypeError(`invalid cid: ${input.cid}`);
  if (!Number.isSafeInteger(input.seq) || input.seq < 0) {
    throw new TypeError(`invalid seq: ${input.seq}`);
  }
  const record: NameRecord = {
    name: input.name,
    did: input.did,
    cid: input.cid,
    seq: input.seq,
    updatedAt: input.updatedAt ?? Date.now(),
    signature: '',
  };
  record.signature = base32Encode(
    ed25519Sign(canonicalNameBytes(record), secretKey),
  );
  return record;
}

export type NameVerifyResult =
  | { ok: true; record: NameRecord }
  | { ok: false; reason: string };

/** Verify a name record end-to-end: shape, cid, did, and signature. */
export function verifyNameRecord(input: unknown): NameVerifyResult {
  if (input === null || typeof input !== 'object') {
    return { ok: false, reason: 'not_an_object' };
  }
  const r = input as Partial<NameRecord>;
  if (!isValidName(r.name)) return { ok: false, reason: 'invalid_name' };
  if (!isDid(r.did)) return { ok: false, reason: 'invalid_did' };
  if (!isContentId(r.cid)) return { ok: false, reason: 'invalid_cid' };
  if (!Number.isSafeInteger(r.seq) || (r.seq as number) < 0) {
    return { ok: false, reason: 'invalid_seq' };
  }
  if (typeof r.updatedAt !== 'number' || !Number.isFinite(r.updatedAt)) {
    return { ok: false, reason: 'invalid_updated_at' };
  }
  if (typeof r.signature !== 'string') {
    return { ok: false, reason: 'invalid_signature' };
  }
  let signature: Uint8Array;
  try {
    signature = base32Decode(r.signature);
  } catch {
    return { ok: false, reason: 'invalid_signature' };
  }
  if (signature.byteLength !== 64) {
    return { ok: false, reason: 'invalid_signature' };
  }
  const record = r as NameRecord;
  const valid = ed25519Verify(
    canonicalNameBytes(record),
    signature,
    publicKeyFromDid(record.did),
  );
  return valid
    ? { ok: true, record }
    : { ok: false, reason: 'signature_mismatch' };
}

export type NameAcceptResult =
  | { accepted: true; updated: boolean; record: NameRecord }
  | { accepted: false; reason: string };

/**
 * Local store of verified name records, keyed by `<did>/<name>`.
 * Only the highest-seq verified record for each name is kept.
 */
export class NameStore {
  private readonly records = new Map<string, NameRecord>();
  private readonly maxRecords: number;

  constructor(maxRecords = 4096) {
    this.maxRecords = Math.max(1, maxRecords);
  }

  get size(): number {
    return this.records.size;
  }

  /**
   * Verify and store a record. A higher seq replaces; the same seq with
   * the same cid is idempotent; a lower seq (replay) or same seq with a
   * different cid (conflict) is rejected.
   */
  accept(input: unknown): NameAcceptResult {
    const verified = verifyNameRecord(input);
    if (!verified.ok) return { accepted: false, reason: verified.reason };
    const record = verified.record;
    const key = `${record.did}/${record.name}`;
    const existing = this.records.get(key);
    if (existing) {
      if (record.seq < existing.seq) {
        return { accepted: false, reason: 'stale_seq' };
      }
      if (record.seq === existing.seq) {
        return record.cid === existing.cid
          ? { accepted: true, updated: false, record: existing }
          : { accepted: false, reason: 'seq_conflict' };
      }
    }
    this.records.set(key, record);
    this.enforceCap();
    return { accepted: true, updated: true, record };
  }

  get(did: string, name: string): NameRecord | undefined {
    return this.records.get(`${did}/${name}`);
  }

  /** All records, most recently updated first. */
  list(): NameRecord[] {
    return [...this.records.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  clear(): void {
    this.records.clear();
  }

  private enforceCap(): void {
    while (this.records.size > this.maxRecords) {
      const oldest = this.list().at(-1);
      if (!oldest) return;
      this.records.delete(`${oldest.did}/${oldest.name}`);
    }
  }
}
