import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  G2tpNode,
  decodePacket,
  encodePackets,
  type G2tpPeer,
  type G2tpWire,
} from '../../packages/protocol/src/index.ts';
import { computeContentId } from '../../packages/protocol/src/index.ts';

/** In-memory wire that drops 30% of packets and shuffles the rest. */
class LossyWire implements G2tpWire {
  handler: ((packet: Buffer, from: G2tpPeer) => void) | null = null;
  peerWire: LossyWire | null = null;
  private me: G2tpPeer;
  constructor(me: G2tpPeer) {
    this.me = me;
  }
  send(packet: Buffer): void {
    if (Math.random() < 0.3) return; // lost on the wire
    const target = this.peerWire;
    if (!target?.handler) return;
    const delay = Math.random() * 20;
    setTimeout(() => target.handler!(packet, this.me), delay);
  }
  onPacket(handler: (packet: Buffer, from: G2tpPeer) => void): void {
    this.handler = handler;
  }
  close(): void {}
}

function pair() {
  const wireA = new LossyWire({ host: 'a', port: 1 });
  const wireB = new LossyWire({ host: 'b', port: 2 });
  wireA.peerWire = wireB;
  wireB.peerWire = wireA;
  const storeB = new Map<string, Uint8Array>();
  const a = new G2tpNode(wireA, { onGet: () => null, onPut: () => false });
  const b = new G2tpNode(wireB, {
    onGet: cid => storeB.get(cid) ?? null,
    onPut: (cid, bytes) => {
      if (computeContentId(bytes) !== cid) return false;
      storeB.set(cid, new Uint8Array(bytes));
      return true;
    },
  });
  return { a, b, storeB, peerB: { host: 'b', port: 2 } };
}

describe('G2TP transport', () => {
  test('packet codec round-trips and rejects junk', () => {
    const [packet] = encodePackets('get', '0011223344556677', new TextEncoder().encode('g2abc'));
    const decoded = decodePacket(packet!);
    assert.equal(decoded?.type, 'get');
    assert.equal(new TextDecoder().decode(decoded!.payload), 'g2abc');
    assert.equal(decodePacket(Buffer.from('hello world hello world')), null);
  });

  test('ping, push and fetch 200KB over a 30%-loss wire', async () => {
    const { a, b, peerB } = pair();
    try {
      assert.equal(await a.ping(peerB), true);
      const bytes = new Uint8Array(200_000);
      for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
      const cid = computeContentId(bytes);
      assert.equal(await a.push(cid, bytes, peerB), true);
      const fetched = await a.fetch(cid, peerB);
      assert.ok(fetched);
      assert.equal(computeContentId(fetched), cid);
      assert.equal(fetched.byteLength, 200_000);
      const missing = await a.fetch(computeContentId(new TextEncoder().encode('nope')), peerB);
      assert.equal(missing, null);
    } finally {
      a.close();
      b.close();
    }
  });

  test('lying put (cid mismatch) is rejected', async () => {
    const { a, b, storeB, peerB } = pair();
    try {
      const bytes = new TextEncoder().encode('real bytes');
      const fakeCid = computeContentId(new TextEncoder().encode('other'));
      assert.equal(await a.push(fakeCid, bytes, peerB), false);
      assert.equal(storeB.size, 0);
    } finally {
      a.close();
      b.close();
    }
  });
});
