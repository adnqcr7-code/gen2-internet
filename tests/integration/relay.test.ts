import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Bridge } from '../../apps/node/src/index.ts';
import { NodeClient } from '../../packages/sdk/src/index.ts';

async function start(bridge: Bridge): Promise<{ base: string; close: () => Promise<void> }> {
  const server = bridge.listen(0);
  await new Promise<void>(r => server.once('listening', r));
  const a = server.address();
  const port = typeof a === 'object' && a !== null ? a.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>(r => server.close(() => r()));
    },
  };
}

describe('GEN2 relay', () => {
  test('home node behind a router is reachable through the relay', async () => {
    const seed = await start(new Bridge({ publishLimit: 100 }));
    // Home node: only outgoing to the relay, like behind home WiFi.
    const homeBridge = new Bridge({ publishLimit: 100, relayUrl: seed.base, relayId: 'homenode1' });
    const home = await start(homeBridge);
    try {
      const homeClient = new NodeClient(home.base);
      const { cid } = await homeClient.pushText('from behind the router');
      assert.equal(homeBridge.relayAddress, `${seed.base}/relay/homenode1`);

      // Stranger only knows the relay address — fetch works.
      const res = await fetch(`${seed.base}/relay/homenode1/c/${cid}`);
      assert.equal(res.status, 200);
      assert.equal(await res.text(), 'from behind the router');

      // Gossip announce through the relay works too.
      const announce = await fetch(`${seed.base}/relay/homenode1/api/peers/announce`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: seed.base, peers: [] }),
      });
      assert.equal(announce.status, 200);
      const body = await announce.json() as { self: string };
      assert.equal(body.self, `${seed.base}/relay/homenode1`);

      // Unknown relay id: clean offline error.
      const offline = await fetch(`${seed.base}/relay/nope1234/c/${cid}`);
      assert.equal(offline.status, 404);
    } finally {
      await home.close();
      await seed.close();
    }
  });
});
