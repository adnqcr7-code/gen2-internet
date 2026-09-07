import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';
import { NodeClient } from '../../packages/sdk/src/index.ts';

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

after(async () => {
  await alice.close();
  await bob.close();
});

describe('node-client (SDK over the HTTP bridge)', () => {
  test('push stores content on the peer and returns the cid', async () => {
    const client = new NodeClient(alice.base);
    const res = await client.pushText('hello from the sdk');
    assert.match(res.cid, /^g2[a-z2-7]{52}$/);
    assert.equal(res.url, `/c/${res.cid}`);
    assert.equal(res.size, 18);
  });

  test('fetch returns the exact bytes and verifies integrity', async () => {
    const client = new NodeClient(alice.base);
    const { cid } = await client.pushText('round trip');
    const text = await client.fetchText(cid);
    assert.equal(text, 'round trip');
  });

  test('fetch rejects a structurally invalid cid', async () => {
    const client = new NodeClient(alice.base);
    await assert.rejects(() => client.fetch('nope'));
    await assert.rejects(() => client.fetch(`g2${'z'.repeat(52)}`));
  });

  test('mirror pulls a cid from another node into this peer', async () => {
    const clientAlice = new NodeClient(alice.base);
    const clientBob = new NodeClient(bob.base);
    const { cid } = await clientAlice.pushText('mirror me');
    const result = await clientBob.mirror(alice.base, cid);
    assert.equal(result.cid, cid);
    assert.equal(result.mirrored, true);
    // Content is now served by Bob too, under the same cid.
    assert.equal(await clientBob.fetchText(cid), 'mirror me');
  });

  test('mirror surfaces origin_not_found for an unknown cid', async () => {
    const missing = `g2${'a'.repeat(52)}`;
    const clientBob = new NodeClient(bob.base);
    await assert.rejects(() => clientBob.mirror(alice.base, missing), /404/);
  });

  test('mirror rejects a malformed cid', async () => {
    const clientBob = new NodeClient(bob.base);
    await assert.rejects(() => clientBob.mirror(alice.base, 'nope'));
  });

  test('mirror rejects a non-http origin', async () => {
    const cid = `g2${'b'.repeat(52)}`;
    const clientBob = new NodeClient(bob.base);
    await assert.rejects(() => clientBob.mirror('ftp://bad', cid));
  });

  test('listCids reports what this peer holds', async () => {
    const client = new NodeClient(alice.base);
    await client.pushText('listable');
    const { cids, size } = await client.listCids();
    assert.ok(cids.length >= 1);
    assert.ok(size >= 1);
  });

  test('health returns ok', async () => {
    const client = new NodeClient(bob.base);
    const health = await client.health();
    assert.deepEqual(health, { ok: true });
  });
});