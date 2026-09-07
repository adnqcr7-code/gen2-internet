import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ContentStore,
  NotFoundError,
  QuotaExceededError,
} from '../../packages/storage/src/index.ts';

describe('content-store', () => {
  test('put returns a cid and get returns the bytes', () => {
    const store = new ContentStore();
    const bytes = new TextEncoder().encode('payload');
    const cid = store.put(bytes);
    assert.deepEqual(store.get(cid), bytes);
    assert.equal(store.size, 1);
    assert.ok(store.has(cid));
  });

  test('same bytes dedupe to the same cid', () => {
    const store = new ContentStore();
    const a = store.put(new Uint8Array([5, 5, 5]));
    const b = store.put(new Uint8Array([5, 5, 5]));
    assert.equal(a, b);
    assert.equal(store.size, 1);
  });

  test('get returns undefined for unknown cid', () => {
    const store = new ContentStore();
    assert.equal(store.get('g2' + 'a'.repeat(52)), undefined);
  });

  test('getVerified returns bytes for a valid cid', () => {
    const store = new ContentStore();
    const bytes = new TextEncoder().encode('original');
    const cid = store.put(bytes);
    assert.deepEqual(store.getVerified(cid), bytes);
  });

  test('getVerified throws NotFoundError for unknown cid', () => {
    const store = new ContentStore();
    assert.throws(
      () => store.getVerified('g2' + 'a'.repeat(52)),
      NotFoundError,
    );
  });

  test('delete removes content', () => {
    const store = new ContentStore();
    const cid = store.put(new Uint8Array([1]));
    assert.equal(store.delete(cid), true);
    assert.equal(store.delete(cid), false);
    assert.equal(store.size, 0);
  });

  test('quota rejects excess bytes', () => {
    const store = new ContentStore({ maxBytes: 10 });
    store.put(new Uint8Array(5));
    assert.throws(() => store.put(new Uint8Array(6)), QuotaExceededError);
  });

  test('quota rejects excess items', () => {
    const store = new ContentStore({ maxItems: 1 });
    store.put(new Uint8Array(0));
    assert.throws(() => store.put(new Uint8Array(0)), QuotaExceededError);
  });

  test('NotFoundError carries the cid', () => {
    const err = new NotFoundError('abc');
    assert.equal(err.cid, 'abc');
    assert.match(err.message, /abc/);
  });
});