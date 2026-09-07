import { verifyContent, type ContentEnvelope } from './encode.ts';

/** Decode a payload, verifying its content id matches (integrity check). */
export function decodeContent(
  cid: unknown,
  bytes: Uint8Array,
): ContentEnvelope {
  return verifyContent(cid, bytes);
}