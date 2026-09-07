import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeContent,
  verifyContent,
  decodeContent,
  encodeFrame,
  decodeFrame,
  decodeFrames,
  MAX_FRAME_BYTES,
} from '../../packages/protocol/src/index.ts';

describe('codec', () => {
  test('encode produces a verifiable envelope', () => {
    const payload = new TextEncoder().encode('hello gen2');
    const env = encodeContent(payload);
    assert.equal(env.size, payload.byteLength);
    const verified = decodeContent(env.cid, env.bytes);
    assert.equal(verified.cid, env.cid);
    assert.deepEqual(verified.bytes, payload);
  });

  test('verifyContent throws on tampered bytes', () => {
    const payload = new TextEncoder().encode('original');
    const env = encodeContent(payload);
    const tampered = new Uint8Array(payload);
    tampered[0] = tampered[0]! ^ 0xff;
    assert.throws(() => verifyContent(env.cid, tampered), /cid mismatch/);
  });

  test('verifyContent accepts an actual valid cid', () => {
    const bytes = new TextEncoder().encode('check');
    const env = encodeContent(bytes);
    const out = verifyContent(env.cid, bytes);
    assert.equal(out.cid, env.cid);
  });

  test('verifyContent throws on malformed cid', () => {
    assert.throws(() => verifyContent('nope', new Uint8Array(0)), TypeError);
  });

  test('frame round-trips single payloads', () => {
    const payload = new Uint8Array([9, 9, 9]);
    const framed = encodeFrame(payload);
    const decoded = decodeFrame(framed);
    assert.ok(decoded);
    assert.deepEqual(decoded.payload, payload);
    assert.equal(decoded.offset, framed.byteLength);
  });

  test('decodeFrame returns null while incomplete', () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const framed = encodeFrame(payload);
    assert.equal(decodeFrame(framed.subarray(0, 3)), null);
    assert.equal(decodeFrame(framed.subarray(0, framed.byteLength - 1)), null);
  });

  test('decodeFrames splits multiple frames and returns the tail', () => {
    const a = encodeFrame(new Uint8Array([1]));
    const b = encodeFrame(new Uint8Array([2, 2]));
    const buffer = new Uint8Array([...a, ...b, 99, 99]);
    const { frames, tail } = decodeFrames(buffer);
    assert.equal(frames.length, 2);
    assert.deepEqual(frames[0], new Uint8Array([1]));
    assert.deepEqual(frames[1], new Uint8Array([2, 2]));
    assert.deepEqual(tail, new Uint8Array([99, 99]));
  });

  test('oversized frame throws', () => {
    assert.throws(
      () => encodeFrame(new Uint8Array(MAX_FRAME_BYTES + 1)),
      RangeError,
    );
    const bad = new Uint8Array(4);
    new DataView(bad.buffer).setUint32(0, MAX_FRAME_BYTES + 1, false);
    assert.throws(() => decodeFrame(bad), RangeError);
  });
});