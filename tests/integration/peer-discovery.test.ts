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

/**
 * Chain topology: C is only told about B, B is only told about A.
 * Nobody is told about everybody — gossip must close the gap.
 */
let a: Running;
let b: Running;
let c: Running;

before(async () => {
  a = await runBridge();
  b = await runBridge({ peers: [a.base] });
  c = await runBridge({ peers: [b.base] });
});

describe('gossip peer discovery', () => {
  after(async () => {
    await Promise.all([a.close(), b.close(), c.close()]);
  });

  test('before gossip, C only knows B', async () => {
    const res = await fetch(`${c.base}/api/peers`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { self: string; peers: { address: string }[] };
    assert.equal(body.self, c.base);
    assert.deepEqual(body.peers.map(p => p.address), [b.base]);
  });

  test('one gossip round teaches C about A (and B about C)', async () => {
    const round = await c.bridge.gossipRound();
    assert.equal(round.contacted, 1);
    assert.equal(round.failed, 0);
    assert.ok(round.learned >= 1);
    assert.ok(c.bridge.peers.has(a.base), 'C learned A through B');
    assert.ok(b.bridge.peers.has(c.base), 'B learned C from its announce');
  });

  test('C can find and mirror content that only A holds', async () => {
    const pub = await fetch(`${a.base}/api/publish`, {
      method: 'POST',
      body: 'only on A',
    });
    const { cid } = (await pub.json()) as { cid: string };

    const find = await fetch(`${c.base}/api/find/${cid}`);
    assert.equal(find.status, 200);
    const found = (await find.json()) as { holders: string[] };
    assert.ok(found.holders.includes(a.base));

    const holder = found.holders[0];
    const mir = await fetch(`${c.base}/api/mirror`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: holder, cid }),
    });
    assert.equal(mir.status, 201);
    const got = await fetch(`${c.base}/c/${cid}`);
    assert.equal(await got.text(), 'only on A');
  });

  test('announce ignores junk addresses instead of storing them', async () => {
    const before = c.bridge.peers.size;
    const res = await fetch(`${c.base}/api/peers/announce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: 'ftp://evil',
        peers: ['javascript:alert(1)', { address: 'not a url' }, 123, null],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { learned: number };
    assert.equal(body.learned, 0);
    assert.equal(c.bridge.peers.size, before);
  });

  test('manual add still works (L-13) and rejects bad addresses', async () => {
    const ok = await fetch(`${a.base}/api/peers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: c.base }),
    });
    assert.equal(ok.status, 201);
    assert.ok(a.bridge.peers.has(c.base));

    const bad = await fetch(`${a.base}/api/peers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: 'g2://nope' }),
    });
    assert.equal(bad.status, 400);
  });

  test('find rejects a malformed cid', async () => {
    const res = await fetch(`${c.base}/api/find/nope`);
    assert.equal(res.status, 400);
  });
});
