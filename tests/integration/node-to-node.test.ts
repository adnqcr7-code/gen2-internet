import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';

interface Running {
  server: Server;
  base: string;
  close(): Promise<void>;
}

function runBridge(opts: ConstructorParameters<typeof Bridge>[0] = {}): Promise<Running> {
  return new Promise((resolve, reject) => {
    const bridge = new Bridge(opts);
    const server = bridge.listen(0);
    server.once('error', reject);
    server.once('listening', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      resolve({
        server,
        base: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>(done => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

let alice: Running;
let bob: Running;

before(async () => {
  alice = await runBridge({ publishLimit: 100 });
  bob = await runBridge({ publishLimit: 100 });
});

describe('node-to-node', () => {
  after(async () => {
    await alice.close();
    await bob.close();
  });

  test('content published on one node is fetchable there', async () => {
    const pub = await fetch(`${alice.base}/api/publish`, {
      method: 'POST',
      body: 'node bidirection',
    });
    assert.equal(pub.status, 201);
    const { cid } = (await pub.json()) as { cid: string };
    const got = await fetch(`${alice.base}/c/${cid}`);
    assert.equal(got.status, 200);
    assert.equal(await got.text(), 'node bidirection');
  });

  test('a second node can mirror the cid and serve it', async () => {
    const pub = await fetch(`${alice.base}/api/publish`, {
      method: 'POST',
      body: 'shared across nodes',
    });
    const { cid } = (await pub.json()) as { cid: string };
    const mir = await fetch(`${bob.base}/api/mirror`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: alice.base, cid }),
    });
    assert.equal(mir.status, 201);
    const res = await fetch(`${bob.base}/c/${cid}`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'shared across nodes');
  });

  test('mirroring an unknown cid returns origin_not_found', async () => {
    const missing = `g2${'a'.repeat(52)}`;
    const mir = await fetch(`${bob.base}/api/mirror`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: alice.base, cid: missing }),
    });
    assert.equal(mir.status, 404);
    assert.equal((await mir.json()).error, 'origin_not_found');
  });

  test('mirror rejects a malformed cid', async () => {
    const mir = await fetch(`${bob.base}/api/mirror`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: alice.base, cid: 'nope' }),
    });
    assert.equal(mir.status, 400);
    assert.equal((await mir.json()).error, 'invalid_cid');
  });

  test('mirror rejects a non-http origin', async () => {
    const cid = `g2${'b'.repeat(52)}`;
    const mir = await fetch(`${bob.base}/api/mirror`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: 'ftp://bad', cid }),
    });
    assert.equal(mir.status, 400);
    assert.equal((await mir.json()).error, 'invalid_origin');
  });

  test('cids endpoint lists stored content', async () => {
    await fetch(`${alice.base}/api/publish`, { method: 'POST', body: 'list-me' });
    const res = await fetch(`${alice.base}/api/cids`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { cids: string[]; size: number };
    assert.ok(body.cids.length >= 1);
    assert.ok(body.size >= 1);
  });
});