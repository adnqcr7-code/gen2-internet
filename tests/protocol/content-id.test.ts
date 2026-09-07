import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContentId,
  isContentId,
  base32Encode,
  base32Decode,
} from '../../packages/protocol/src/index.ts';

describe('content-id', () => {
  test('is deterministic for identical bytes', () => {
    const a = computeContentId(new Uint8Array([1, 2, 3]));
    const b = computeContentId(new Uint8Array([1, 2, 3]));
    assert.equal(a, b);
  });

  test('differs when bytes differ', () => {
    const a = computeContentId(new Uint8Array([1, 2, 3]));
    const b = computeContentId(new Uint8Array([1, 2, 4]));
    assert.notEqual(a, b);
  });

  test('empty payload has a stable, valid cid', () => {
    const cid = computeContentId(new Uint8Array(0));
    assert.equal(cid.length, 2 + 52);
    assert.equal(cid.slice(0, 2), 'g2');
    assert.ok(isContentId(cid));
  });

  test('isContentId rejects non-cids', () => {
    assert.equal(isContentId(''), false);
    assert.equal(isContentId('g2'), false);
    assert.equal(isContentId('g2' + 'a'.repeat(51)), false);
    assert.equal(isContentId('g2' + 'a'.repeat(52)), true);
    assert.equal(isContentId('G2' + 'a'.repeat(52)), false);
    assert.equal(isContentId(42), false);
    assert.equal(isContentId(null), false);
  });

  test('base32 round-trips', () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 254, 255]);
    const enc = base32Encode(bytes);
    assert.deepEqual(base32Decode(enc), bytes);
  });

  test('base32Decode rejects invalid characters', () => {
    assert.throws(() => base32Decode('abc!'), /Invalid base32/);
  });
});