import { computeContentId, isContentId, type ContentId } from '../content-id.ts';

export interface ContentEnvelope {
  cid: ContentId;
  size: number;
  bytes: Uint8Array;
}

/**
 * Wrap raw payload bytes in a GEN2 content envelope: the identifier is
 * derived from the payload itself, so it is verifiable and immutable.
 */
export function encodeContent(bytes: Uint8Array): ContentEnvelope {
  return { cid: computeContentId(bytes), size: bytes.byteLength, bytes };
}

/**
 * Verify that a CID actually matches the payload it claims to represent.
 * Returns the verified envelope on success, else throws.
 */
export function verifyContent(cid: unknown, bytes: Uint8Array): ContentEnvelope {
  if (typeof cid !== 'string' || !isContentId(cid)) {
    throw new TypeError('verifyContent: invalid content id');
  }
  const actual = computeContentId(bytes);
  if (actual !== cid) {
    throw new Error(
      `verifyContent: cid mismatch (wanted ${cid}, got ${actual})`,
    );
  }
  return { cid, size: bytes.byteLength, bytes };
}