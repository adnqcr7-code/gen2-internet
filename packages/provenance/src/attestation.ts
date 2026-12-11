import { base32Decode, base32Encode, isContentId } from '@gen2/protocol';
import {
  ed25519Sign,
  ed25519Verify,
  isDid,
  publicKeyFromDid,
  type SecretKeyBytes,
} from '@gen2/identity';

/**
 * Signed publishing / provenance (SPEC.md L-17): an attestation is a
 * signed claim "I, this did, authored this cid" — optionally disclosing
 * AI assistance (L-7: AI is a tool, disclosed, not banned) and a parent
 * cid it was derived from. The attestation is separate from the content,
 * so the cid stays the hash of the raw bytes and anyone can verify the
 * claim against the did alone. Unsigned content remains first-class;
 * provenance is transparent, not a gate (L-9).
 */

export interface Attestation {
  cid: string;
  did: string;
  kind: 'author';
  /** Creator-disclosed AI assistance. */
  aiAssisted: boolean;
  /** Parent content this was derived/remixed from, if any. */
  derivedFrom?: string;
  note?: string;
  createdAt: number;
  /** Ed25519 signature over canonicalAttestationBytes, base32. */
  signature: string;
}

/** Max attestations carried in one gossip message. */
export const MAX_ATTESTATIONS_PER_MESSAGE = 128;
const MAX_NOTE_CHARS = 280;

export function canonicalAttestationBytes(
  a: Omit<Attestation, 'signature'>,
): Uint8Array {
  return new TextEncoder().encode(
    [
      'gen2-attest-v1',
      a.did,
      a.cid,
      a.kind,
      a.aiAssisted ? 'ai-assisted' : 'no-ai',
      a.derivedFrom ?? '',
      a.note ?? '',
      String(a.createdAt),
    ].join('\n'),
  );
}

export function createAttestation(
  input: {
    cid: string;
    did: string;
    aiAssisted?: boolean;
    derivedFrom?: string;
    note?: string;
    createdAt?: number;
  },
  secretKey: SecretKeyBytes,
): Attestation {
  if (!isDid(input.did)) throw new TypeError(`invalid did: ${input.did}`);
  if (!isContentId(input.cid)) throw new TypeError(`invalid cid: ${input.cid}`);
  if (input.derivedFrom !== undefined && !isContentId(input.derivedFrom)) {
    throw new TypeError(`invalid derivedFrom cid: ${input.derivedFrom}`);
  }
  if (input.note !== undefined && input.note.length > MAX_NOTE_CHARS) {
    throw new TypeError(`note exceeds ${MAX_NOTE_CHARS} chars`);
  }
  const attestation: Attestation = {
    cid: input.cid,
    did: input.did,
    kind: 'author',
    aiAssisted: input.aiAssisted ?? false,
    ...(input.derivedFrom ? { derivedFrom: input.derivedFrom } : {}),
    ...(input.note ? { note: input.note } : {}),
    createdAt: input.createdAt ?? Date.now(),
    signature: '',
  };
  attestation.signature = base32Encode(
    ed25519Sign(canonicalAttestationBytes(attestation), secretKey),
  );
  return attestation;
}

export type AttestationVerifyResult =
  | { ok: true; attestation: Attestation }
  | { ok: false; reason: string };

export function verifyAttestation(input: unknown): AttestationVerifyResult {
  if (input === null || typeof input !== 'object') {
    return { ok: false, reason: 'not_an_object' };
  }
  const a = input as Partial<Attestation>;
  if (!isDid(a.did)) return { ok: false, reason: 'invalid_did' };
  if (!isContentId(a.cid)) return { ok: false, reason: 'invalid_cid' };
  if (a.kind !== 'author') return { ok: false, reason: 'invalid_kind' };
  if (typeof a.aiAssisted !== 'boolean') {
    return { ok: false, reason: 'invalid_ai_assisted' };
  }
  if (a.derivedFrom !== undefined && !isContentId(a.derivedFrom)) {
    return { ok: false, reason: 'invalid_derived_from' };
  }
  if (
    a.note !== undefined &&
    (typeof a.note !== 'string' || a.note.length > MAX_NOTE_CHARS)
  ) {
    return { ok: false, reason: 'invalid_note' };
  }
  if (typeof a.createdAt !== 'number' || !Number.isFinite(a.createdAt)) {
    return { ok: false, reason: 'invalid_created_at' };
  }
  if (typeof a.signature !== 'string') {
    return { ok: false, reason: 'invalid_signature' };
  }
  let signature: Uint8Array;
  try {
    signature = base32Decode(a.signature);
  } catch {
    return { ok: false, reason: 'invalid_signature' };
  }
  if (signature.byteLength !== 64) {
    return { ok: false, reason: 'invalid_signature' };
  }
  const attestation = a as Attestation;
  const valid = ed25519Verify(
    canonicalAttestationBytes(attestation),
    signature,
    publicKeyFromDid(attestation.did),
  );
  return valid
    ? { ok: true, attestation }
    : { ok: false, reason: 'signature_mismatch' };
}

export type AttestationAcceptResult =
  | { accepted: true; updated: boolean; attestation: Attestation }
  | { accepted: false; reason: string };

/**
 * Verified attestations, one per (cid, did) — an author can update their
 * claim (e.g. add AI disclosure) with a newer createdAt.
 */
export class AttestationStore {
  private readonly byKey = new Map<string, Attestation>();
  private readonly maxRecords: number;

  constructor(maxRecords = 8192) {
    this.maxRecords = Math.max(1, maxRecords);
  }

  get size(): number {
    return this.byKey.size;
  }

  accept(input: unknown): AttestationAcceptResult {
    const verified = verifyAttestation(input);
    if (!verified.ok) return { accepted: false, reason: verified.reason };
    const attestation = verified.attestation;
    const key = `${attestation.cid}|${attestation.did}`;
    const existing = this.byKey.get(key);
    if (existing && existing.createdAt >= attestation.createdAt) {
      return { accepted: true, updated: false, attestation: existing };
    }
    this.byKey.set(key, attestation);
    this.enforceCap();
    return { accepted: true, updated: true, attestation };
  }

  /** Verified author claims for a cid, newest first. */
  forCid(cid: string): Attestation[] {
    return this.list().filter(a => a.cid === cid);
  }

  list(): Attestation[] {
    return [...this.byKey.values()].sort((x, y) => y.createdAt - x.createdAt);
  }

  clear(): void {
    this.byKey.clear();
  }

  private enforceCap(): void {
    while (this.byKey.size > this.maxRecords) {
      const oldest = this.list().at(-1);
      if (!oldest) return;
      this.byKey.delete(`${oldest.cid}|${oldest.did}`);
    }
  }
}
