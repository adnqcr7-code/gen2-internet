import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';

interface Running {
  bridge: Bridge;
  server: Server;
  base: string;
  close(): Promise<void>;
}

function runBridge(opts: ConstructorParameters<typeof Bridge>[0] = {}): Promise<Running> {
  return new Promise((resolve, reject) => {
    const bridge = new Bridge({ publishLimit: 100, replicationFactor: 3, ...opts });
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
let cid: string;

before(async () => {
  a = await runBridge();
  b = await runBridge({ peers: [a.base] });
  c = await runBridge({ peers: [b.base] });
  // Converge peer knowledge: C learns A via B, then everyone gossips.
  await c.bridge.gossipRound();
  await b.bridge.gossipRound();
  await a.bridge.gossipRound();
});

describe('auto-replication', () => {
  after(async () => {
    await Promise.allSettled([a.close(), b.close(), c.close()]);
  });

  test('publishing on A spreads copies to B and C (factor 3)', async () => {
    const pub = await fetch(`${a.base}/api/publish`, {
      method: 'POST',
      body: 'survive A going offline',
    });
    assert.equal(pub.status, 201);
    cid = ((await pub.json()) as { cid: string }).cid;

    // Publish triggers replication in the background; also run explicitly.
    await a.bridge.replicateRound();
    await b.bridge.replicateRound();
    await c.bridge.replicateRound();

    assert.ok(b.bridge.store.has(cid), 'B holds a copy');
    assert.ok(c.bridge.store.has(cid), 'C holds a copy');

    const status = (await (await fetch(`${a.base}/api/replication`)).json()) as {
      factor: number;
      content: { cid: string; holders: string[] }[];
    };
    assert.equal(status.factor, 3);
    const entry = status.content.find(e => e.cid === cid);
    assert.ok(entry && entry.holders.length >= 3, JSON.stringify(entry));
  });

  test('gossip announces provides, so peers learn holders without asking', async () => {
    const pub = await fetch(`${a.base}/api/publish`, {
      method: 'POST',
      body: 'announced content',
    });
    const announced = ((await pub.json()) as { cid: string }).cid;
    await b.bridge.gossipRound();
    assert.ok(
      b.bridge.routes.peersFor(announced).includes(a.base as never),
      'B learned from gossip that A provides it',
    );
  });

  test('content survives A going offline', async () => {
    await a.close();
    const got = await fetch(`${c.base}/c/${cid}`);
    assert.equal(got.status, 200);
    assert.equal(await got.text(), 'survive A going offline');

    const find = (await (await fetch(`${b.base}/api/find/${cid}`)).json()) as {
      holders: string[];
    };
    assert.ok(find.holders.includes(c.base));
    assert.ok(!find.holders.includes(a.base));
  });

  test('junk provides in an announce are ignored', async () => {
    const res = await fetch(`${b.base}/api/peers/announce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: c.base,
        peers: [],
        provides: ['junk', 123, null, 'g2' + 'a'.repeat(10)],
      }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(b.bridge.routes.peersFor('junk'), []);
  });
});
