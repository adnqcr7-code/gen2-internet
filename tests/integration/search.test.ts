import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';
import { createIdentity } from '../../packages/identity/src/index.ts';
import { createAttestation } from '../../packages/provenance/src/index.ts';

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

describe('federated search', () => {
  after(async () => {
    await Promise.allSettled([a.close(), b.close(), c.close()]);
  });

  test('content published on A is findable by tag from C', async () => {
    const me = await createIdentity('ada');
    const pub = await fetch(`${a.base}/api/publish`, { method: 'POST', body: 'beats' });
    const { cid } = (await pub.json()) as { cid: string };
    const attestation = createAttestation(
      { cid, did: me.did, title: 'Midnight lofi mix', tags: ['lofi', 'music'] },
      me.secretKey,
    );
    await fetch(`${a.base}/api/attestations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(attestation),
    });
    await b.bridge.gossipRound();
    await c.bridge.gossipRound();

    const res = await fetch(`${c.base}/api/search?q=lofi`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      results: { cid: string; title?: string; did: string }[];
    };
    assert.equal(body.results[0]?.cid, cid);
    assert.equal(body.results[0]?.title, 'Midnight lofi mix');
    assert.equal(body.results[0]?.did, me.did);

    const none = (await (await fetch(`${c.base}/api/search?q=zzzz`)).json()) as {
      results: unknown[];
    };
    assert.equal(none.results.length, 0);
  });

  test('empty query is rejected', async () => {
    const res = await fetch(`${c.base}/api/search`);
    assert.equal(res.status, 400);
  });
});
