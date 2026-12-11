import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { DhtNode, type DhtContact } from '../../packages/discovery/src/index.ts';
import { computeContentId } from '../../packages/protocol/src/index.ts';

describe('GEN2 DHT addressing', () => {
  test('60 nodes: join via one seed, find providers with no directory', async () => {
    const nodes = new Map<string, DhtNode>();
    const contactOf = (node: DhtNode): DhtContact => ({
      id: node.id,
      host: node.id,
      port: 4547,
      http: `http://${node.id.slice(0, 8)}:4545`,
    });
    const makeRpc = () => ({
      findNode: async (peer: DhtContact, targetId: string) =>
        nodes.get(peer.id)!.handleFindNode(targetId),
      findProviders: async (peer: DhtContact, key: string) =>
        nodes.get(peer.id)!.handleFindProviders(key),
      storeProvider: async (peer: DhtContact, key: string, provider: string) =>
        nodes.get(peer.id)!.handleStoreProvider(key, provider),
    });
    const all: DhtNode[] = [];
    for (let i = 0; i < 60; i++) {
      const node = new DhtNode({ rpc: makeRpc() });
      nodes.set(node.id, node);
      all.push(node);
    }
    // Everyone joins through node 0 only.
    for (const node of all.slice(1)) {
      await node.bootstrap(contactOf(all[0]!));
    }
    assert.ok(all[59]!.size > 0, 'last node learned contacts');

    // Node 42 provides a cid; node 7 (never met 42 directly) finds it.
    const cid = computeContentId(new TextEncoder().encode('dht treasure'));
    await all[42]!.provide(cid, 'http://node42:4545');
    const providers = await all[7]!.findProviders(cid);
    assert.ok(
      providers.includes('http://node42:4545'),
      `found provider via DHT walk: ${providers.join(',')}`,
    );

    // Unknown cid: empty, no crash.
    const none = await all[7]!.findProviders(
      computeContentId(new TextEncoder().encode('nothing')),
    );
    assert.deepEqual(none, []);
  });
});
