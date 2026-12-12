/**
 * Provenance: signed JSON envelopes for published content.
 *
 * A signed publish wraps the author's bytes in:
 *   { "g2signed": 1, "did": "did:gen2:…", "sig": "<base64>",
 *     "data": "<base64>", "label": "…" }
 * The bridge stores the envelope bytes like any other content; readers
 * detect the envelope, verify the signature over the inner bytes, and
 * display authorship. Unsigned content stays a first-class citizen.
 */

import { decodeText, encodeText, fromBase64, toBase64, verifyBytesAgainstCid } from './content.ts';
import { verifyForDid } from './identity.ts';
import { isDid } from './security.ts';

export const ENVELOPE_MARKER = 'g2signed';

export interface SignedEnvelope {
  g2signed: 1;
  did: string;
  sig: string;
  data: string;
  label?: string;
}

export type ProvenanceStatus =
  | { kind: 'unsigned' }
  | { kind: 'signed-verified'; did: string; label?: string }
  | { kind: 'signed-invalid'; did: string; reason: string }
  | { kind: 'malformed'; reason: string };

/** Wrap raw bytes in a signed envelope. */
export function buildEnvelope(
  data: Uint8Array,
  did: string,
  signature: Uint8Array,
  label?: string,
): Uint8Array {
  const envelope: SignedEnvelope = {
    g2signed: 1,
    did,
    sig: toBase64(signature),
    data: toBase64(data),
    ...(label ? { label } : {}),
  };
  return encodeText(JSON.stringify(envelope));
}

/** Try to parse stored bytes as a signed envelope; null when unsigned. */
export function parseEnvelope(bytes: Uint8Array): SignedEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeText(bytes));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const env = parsed as Partial<SignedEnvelope>;
  if (env.g2signed !== 1) return null;
  if (typeof env.did !== 'string' || typeof env.sig !== 'string') return null;
  if (typeof env.data !== 'string') return null;
  return env as SignedEnvelope;
}

/** Unwrap the inner payload bytes of an envelope (throws when corrupt). */
export function envelopePayload(env: SignedEnvelope): Uint8Array {
  return fromBase64(env.data);
}

/**
 * Full provenance check for stored bytes:
 * integrity (cid match) is assumed already checked by the caller;
 * this resolves authorship.
 */
export async function checkProvenance(bytes: Uint8Array): Promise<ProvenanceStatus> {
  const env = parseEnvelope(bytes);
  if (!env) return { kind: 'unsigned' };
  if (!isDid(env.did)) return { kind: 'malformed', reason: 'envelope has an invalid did' };
  let payload: Uint8Array;
  let signature: Uint8Array;
  try {
    payload = envelopePayload(env);
    signature = fromBase64(env.sig);
  } catch {
    return { kind: 'malformed', reason: 'envelope base64 is corrupt' };
  }
  if (signature.byteLength !== 64) {
    return { kind: 'signed-invalid', did: env.did, reason: 'signature must be 64 bytes' };
  }
  const ok = await verifyForDid(env.did, payload, signature);
  if (!ok) return { kind: 'signed-invalid', did: env.did, reason: 'signature mismatch' };
  return { kind: 'signed-verified', did: env.did, label: env.label };
}

/** Integrity + provenance in one call for the viewer. */
export async function verifyStoredBytes(
  bytes: Uint8Array,
  expectedCid: string,
): Promise<{ integrityOk: boolean; provenance: ProvenanceStatus }> {
  const integrityOk = await verifyBytesAgainstCid(bytes, expectedCid);
  if (!integrityOk) {
    return { integrityOk, provenance: { kind: 'malformed', reason: 'bytes do not match cid' } };
  }
  return { integrityOk, provenance: await checkProvenance(bytes) };
}

/**
 * Build a signed author attestation (SPEC L-17/L-19) in the browser.
 * Canonical bytes must match packages/provenance exactly: v2 domain when
 * title/tags are present, v1 otherwise. The signature is base32.
 */
export async function buildAttestation(
  input: {
    cid: string;
    did: string;
    aiAssisted: boolean;
    title?: string;
    tags?: string[];
    derivedFrom?: string;
  },
  sign: (bytes: Uint8Array) => Promise<Uint8Array>,
): Promise<Record<string, unknown>> {
  const { base32Encode } = await import('./content.ts');
  const createdAt = Date.now();
  const title = input.title?.trim() || undefined;
  const tags = input.tags?.length ? input.tags : undefined;
  const base = [
    input.did,
    input.cid,
    'author',
    input.aiAssisted ? 'ai-assisted' : 'no-ai',
    input.derivedFrom ?? '',
    '',
    String(createdAt),
  ];
  const lines =
    title === undefined && tags === undefined
      ? ['gen2-attest-v1', ...base]
      : ['gen2-attest-v2', ...base, title ?? '', (tags ?? []).join(',')];
  const signature = await sign(encodeText(lines.join('\n')));
  return {
    cid: input.cid,
    did: input.did,
    kind: 'author',
    aiAssisted: input.aiAssisted,
    ...(title ? { title } : {}),
    ...(tags ? { tags } : {}),
    ...(input.derivedFrom ? { derivedFrom: input.derivedFrom } : {}),
    createdAt,
    signature: base32Encode(signature),
  };
}

/** Build a signed name record (SPEC L-16) in the browser. */
export async function buildNameRecord(
  input: { name: string; did: string; cid: string; seq: number },
  sign: (bytes: Uint8Array) => Promise<Uint8Array>,
): Promise<Record<string, unknown>> {
  const { base32Encode } = await import('./content.ts');
  const updatedAt = Date.now();
  const canonical = encodeText(
    ['gen2-name-v1', input.did, input.name, input.cid, String(input.seq), String(updatedAt)].join('\n'),
  );
  const signature = await sign(canonical);
  return { ...input, updatedAt, signature: base32Encode(signature) };
}

/** Build a signed profile record (SPEC L-31) in the browser. */
export async function buildProfile(
  input: { did: string; username: string },
  sign: (bytes: Uint8Array) => Promise<Uint8Array>,
): Promise<Record<string, unknown>> {
  const { base32Encode } = await import('./content.ts');
  const updatedAt = Date.now();
  const canonical = encodeText(
    ['gen2-profile-v1', input.did, input.username, '', String(updatedAt)].join('\n'),
  );
  const signature = await sign(canonical);
  return { did: input.did, username: input.username, updatedAt, signature: base32Encode(signature) };
}
