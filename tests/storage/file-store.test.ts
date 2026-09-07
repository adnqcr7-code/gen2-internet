import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { FileStore, ContentStore } from '../../packages/storage/src/index.ts';

const encoder = new TextEncoder();

describe('FileStore', () => {
  const dirs: string[] = [];

  function tempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'gen2-filestore-'));
    dirs.push(dir);
    return dir;
  }

  after(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  test('persists bytes to disk under content-address filenames', () => {
    const store = new FileStore(tempDir());
    const cid = store.put(encoder.encode('durable bytes'));
    assert.match(cid, /^g2[a-z2-7]{52}$/);
    assert.equal(store.has(cid), true);
    assert.equal(store.cids().includes(cid), true);
    const entry = store.get(cid);
    assert.ok(entry);
    assert.deepEqual(new TextDecoder().decode(entry!.bytes), 'durable bytes');
  });

  test('survives instance restart (same bytes -> same cid)', () => {
    const dir = tempDir();
    const first = new FileStore(dir);
    const cid = first.put(encoder.encode('across restart'));
    const second = new FileStore(dir);
    assert.equal(second.has(cid), true);
    assert.deepEqual(new TextDecoder().decode(second.get(cid)!.bytes), 'across restart');
  });

  test('delete removes content from disk', () => {
    const store = new FileStore(tempDir());
    const cid = store.put(encoder.encode('gone'));
    assert.equal(store.delete(cid), true);
    assert.equal(store.has(cid), false);
  });

  test('clear empties the store', () => {
    const store = new FileStore(tempDir());
    store.put(encoder.encode('a'));
    store.put(encoder.encode('b'));
    store.clear();
    assert.equal(store.size, 0);
  });

  test('ContentStore accepts a FileStore backend', () => {
    const dir = tempDir();
    const content = new ContentStore({ backend: new FileStore(dir) });
    const cid = content.put(encoder.encode('via content store'));
    const got = content.getVerified(cid);
    assert.deepEqual(new TextDecoder().decode(got), 'via content store');
  });

  test('files actually exist on disk', async () => {
    const dir = tempDir();
    const store = new FileStore(dir);
    const cid = store.put(encoder.encode('on disk'));
    const { readdirSync } = await import('node:fs');
    const names = readdirSync(dir);
    assert.ok(names.includes(cid.slice(2)), `expected ${cid.slice(2)} on disk`);
    assert.ok(existsSync(join(dir, cid.slice(2))));
  });
});