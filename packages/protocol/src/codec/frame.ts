/** Length-prefixed frame codec for GEN2 streams. */

const HEADER_BYTES = 4;
export const MAX_FRAME_BYTES = 64 * 1024 * 1024;

export interface Frame {
  payload: Uint8Array;
  offset: number; // bytes consumed from the input buffer
}

/**
 * Prefix a payload with a 4-byte big-endian length. Returns a new array.
 */
export function encodeFrame(payload: Uint8Array): Uint8Array {
  const len = payload.byteLength;
  if (len > MAX_FRAME_BYTES) {
    throw new RangeError(`frame too large: ${len} bytes`);
  }
  const out = new Uint8Array(HEADER_BYTES + len);
  new DataView(out.buffer).setUint32(0, len, false);
  out.set(payload, HEADER_BYTES);
  return out;
}

/**
 * Read a single length-prefixed frame from the start of a byte buffer.
 * Returns null when more bytes are needed. Throws on malformed input.
 */
export function decodeFrame(buffer: Uint8Array): Frame | null {
  if (buffer.byteLength < HEADER_BYTES) return null;
  const len = new DataView(buffer.buffer, buffer.byteOffset).getUint32(0, false);
  if (len > MAX_FRAME_BYTES) {
    throw new RangeError(`frame length exceeds limit: ${len}`);
  }
  if (buffer.byteLength < HEADER_BYTES + len) return null;
  return {
    payload: buffer.slice(HEADER_BYTES, HEADER_BYTES + len),
    offset: HEADER_BYTES + len,
  };
}

/** Split a buffer into whole frames, returning the leftover tail. */
export function decodeFrames(
  buffer: Uint8Array,
): { frames: Uint8Array[]; tail: Uint8Array } {
  const frames: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const frame = decodeFrame(buffer.subarray(offset));
    if (frame === null) break;
    frames.push(frame.payload);
    offset += frame.offset;
  }
  return { frames, tail: buffer.slice(offset) };
}