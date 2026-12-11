import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';
import { createIdentity, createNameRecord } from '../../packages/identity/src/index.ts';

interface Running {
  bridge: Bridge;
  server: Server;
  base: string;
  close(): Promise<void>;
}

function runBridge(opts: ConstructorParameters<typeof Bridge>[0] = {}): Promise<Running> {
  return new Promise((resolve, reject) => {
    const bridge = new Bridge({ publishLimit: 100, ...opts });
    const server = bridge.listen(0);
    server.once('error', reject);
    server.once('listening', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      resolve({
        bridge,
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

let a: Running;
let b: Running;
let c: Running;

before(async () => {
  a = await runBridge();
  b = await runBridge({ peers: [a.base] });
  c = await runBridge({ peers: [b.base] });
  await c.bridge.gossipRound();
  await b.bridge.gossipRound();
  await a.bridge.gossipRound();
});

describe('signed names over gossip', () => {
  after(async () => {
    await Promise.allSettled([a.close(), b.close(), c.close()]);
  });

  test('name published on A resolves on C and serves content', async () => {
    const me = await createIdentity('ada');
    const pub = await fetch(`${a.base}/api/publish`, { method: 'POST', body: 'my blog v1' });
    const { cid } = (await pub.json()) as { cid: string };
    await a.bridge.replicateRound();

    const record = createNameRecord({ name: 'blog', did: me.did, cid, seq: 1 }, me.secretKey);
    const posted = await fetch(`${a.base}/api/names`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    assert.equal(posted.status, 201);

    // Gossip carries the record A -> B -> C.
    await b.bridge.gossipRound();
    await c.bridge.gossipRound();

    const resolved = await fetch(
      `${c.base}/api/names/${encodeURIComponent(me.did)}/blog`,
    );
    assert.equal(resolved.status, 200);
    assert.equal(((await resolved.json()) as { cid: string }).cid, cid);

    const page = await fetch(`${c.base}/n/${encodeURIComponent(me.did)}/blog`);
    assert.equal(page.status, 200);
    assert.equal(await page.text(), 'my blog v1');

    // Update: same name, new content, higher seq.
    const pub2 = await fetch(`${a.base}/api/publish`, { method: 'POST', body: 'my blog v2' });
    const cid2 = ((await pub2.json()) as { cid: string }).cid;
    await a.bridge.replicateRound();
    const record2 = createNameRecord({ name: 'blog', did: me.did, cid: cid2, seq: 2 }, me.secretKey);
    await fetch(`${a.base}/api/names`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record2),
    });
    await b.bridge.gossipRound();
    await c.bridge.gossipRound();
    const page2 = await fetch(`${c.base}/n/${encodeURIComponent(me.did)}/blog`);
    assert.equal(await page2.text(), 'my blog v2');

    // Replay of the old record is rejected.
    const replay = await fetch(`${c.base}/api/names`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    assert.equal(replay.status, 409);
  });

  test('forged name record is rejected', async () => {
    const victim = await createIdentity();
    const attacker = await createIdentity();
    const pub = await fetch(`${a.base}/api/publish`, { method: 'POST', body: 'evil' });
    const { cid } = (await pub.json()) as { cid: string };
    const forged = createNameRecord(
      { name: 'blog', did: victim.did, cid, seq: 100 },
      attacker.secretKey,
    );
    const res = await fetch(`${a.base}/api/names`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(forged),
    });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { error: string }).error, 'signature_mismatch');
  });

  test('unknown name 404s', async () => {
    const me = await createIdentity();
    const res = await fetch(`${c.base}/api/names/${encodeURIComponent(me.did)}/nope`);
    assert.equal(res.status, 404);
  });
});
