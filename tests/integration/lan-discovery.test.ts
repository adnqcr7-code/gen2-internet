import { test, describe } from 'node:test';
import { createSocket } from 'node:dgram';

/** Some sandboxes block UDP sends entirely; LAN discovery needs a real LAN. */
function udpSendWorks(): Promise<boolean> {
  return new Promise(resolve => {
    const socket = createSocket('udp4');
    socket.send(Buffer.from('probe'), 14546, '127.0.0.1', err => {
      socket.close();
      resolve(!err);
    });
  });
}
import assert from 'node:assert/strict';
import {
  LanDiscovery,
  parseLanHello,
} from '../../packages/discovery/src/index.ts';

describe('offline LAN discovery', () => {
  test('hello parsing rejects junk and spoofed shapes', () => {
    assert.equal(parseLanHello(Buffer.from('nope')), null);
    assert.equal(
      parseLanHello(Buffer.from(JSON.stringify({ gen2: 1, type: 'hello', id: 'x', port: 4545 }))),
      null,
    );
    assert.ok(
      parseLanHello(
        Buffer.from(
          JSON.stringify({ gen2: 1, type: 'hello', id: 'abcdefgh', port: 4545 }),
        ),
      ),
    );
  });

  test('two nodes find each other with no seed and no internet', async t => {
    if (!(await udpSendWorks())) {
      t.skip('UDP sends blocked in this sandbox; needs a real LAN');
      return;
    }
    const foundByA: string[] = [];
    const foundByB: string[] = [];
    const port = 14546;
    const a = new LanDiscovery({
      httpPort: 4611,
      discoveryPort: port,
      intervalMs: 200,
      targets: ['127.0.0.1'],
      onPeer: addr => foundByA.push(addr),
    });
    const b = new LanDiscovery({
      httpPort: 4612,
      discoveryPort: port,
      intervalMs: 200,
      targets: ['127.0.0.1'],
      onPeer: addr => foundByB.push(addr),
    });
    a.start();
    b.start();
    try {
      const deadline = Date.now() + 5_000;
      while (
        Date.now() < deadline &&
        !(foundByA.includes('http://127.0.0.1:4612') &&
          foundByB.includes('http://127.0.0.1:4611'))
      ) {
        await new Promise(r => setTimeout(r, 100));
      }
      assert.ok(foundByA.includes('http://127.0.0.1:4612'), 'A found B');
      assert.ok(foundByB.includes('http://127.0.0.1:4611'), 'B found A');
      assert.ok(!foundByA.includes('http://127.0.0.1:4611'), 'A ignores itself');
    } finally {
      a.stop();
      b.stop();
    }
  });
});
