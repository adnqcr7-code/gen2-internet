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

describe('signed publishing over gossip', () => {
  after(async () => {
    await Promise.allSettled([a.close(), b.close(), c.close()]);
  });

  test('author claim published on A is verifiable from C', async () => {
    const me = await createIdentity('ada');
    const pub = await fetch(`${a.base}/api/publish`, {
      method: 'POST',
      body: 'a song I made with AI help',
    });
    const { cid } = (await pub.json()) as { cid: string };
    const attestation = createAttestation(
      { cid, did: me.did, aiAssisted: true },
      me.secretKey,
    );
    const posted = await fetch(`${a.base}/api/attestations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(attestation),
    });
    assert.equal(posted.status, 201);

    await b.bridge.gossipRound();
    await c.bridge.gossipRound();

    const res = await fetch(`${c.base}/api/attestations/${cid}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      attestations: { did: string; aiAssisted: boolean }[];
    };
    assert.equal(body.attestations.length, 1);
    assert.equal(body.attestations[0]?.did, me.did);
    assert.equal(body.attestations[0]?.aiAssisted, true);
  });

  test('forged author claim is rejected', async () => {
    const victim = await createIdentity();
    const attacker = await createIdentity();
    const pub = await fetch(`${a.base}/api/publish`, { method: 'POST', body: 'not yours' });
    const { cid } = (await pub.json()) as { cid: string };
    const forged = createAttestation({ cid, did: victim.did }, attacker.secretKey);
    const res = await fetch(`${a.base}/api/attestations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(forged),
    });
    assert.equal(res.status, 400);
    const list = (await (await fetch(`${a.base}/api/attestations/${cid}`)).json()) as {
      attestations: unknown[];
    };
    assert.equal(list.attestations.length, 0);
  });
});
