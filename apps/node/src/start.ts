/**
 * GEN2 node entry point (production-ish):
 *
 *   GEN2_PORT=4545 GEN2_STORE_DIR=./.gen2-store node apps/node/src/start.ts
 *
 * Persists content on disk, seeds any peer bridge on boot, and stays up
 * until killed. SIGINT/SIGTERM close cleanly.
 */
import { Gen2Node } from './server.ts';
import { FileStore } from '@gen2/storage';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const port = Number(process.env.GEN2_PORT ?? 4545);
const storeDir = resolve(process.env.GEN2_STORE_DIR ?? '.gen2-store');

mkdirSync(storeDir, { recursive: true });

const seedUrls = (process.env.GEN2_PEERS ?? '')
  .split(',')
  .map((s: string) => s.trim())
  .filter(Boolean);

const node = new Gen2Node({
  backend: new FileStore(storeDir),
  selfAddress: process.env.GEN2_SELF_URL || undefined,
  peers: seedUrls,
  replicationFactor: Number(process.env.GEN2_REPLICATION_FACTOR ?? 3),
  stateFile: resolve(
    process.env.GEN2_STATE_FILE ?? `${storeDir}/state.json`,
  ),
  maxPayloadBytes: process.env.GEN2_MAX_PAYLOAD_BYTES
    ? Number(process.env.GEN2_MAX_PAYLOAD_BYTES)
    : undefined,
  maxStoreBytes: process.env.GEN2_MAX_STORE_BYTES
    ? Number(process.env.GEN2_MAX_STORE_BYTES)
    : undefined,
  maxStoreItems: process.env.GEN2_MAX_STORE_ITEMS
    ? Number(process.env.GEN2_MAX_STORE_ITEMS)
    : undefined,
  relayUrl: process.env.GEN2_RELAY || undefined,
  relayId: process.env.GEN2_RELAY_ID || undefined,
  lan: process.env.GEN2_LAN !== '0',
  udpPort:
    process.env.GEN2_UDP === '0'
      ? 0
      : Number(process.env.GEN2_UDP_PORT ?? 4547),
});
const actualPort = await node.listen(port);

console.log(`GEN2 node listening on http://127.0.0.1:${actualPort}`);
console.log(`Browser UI   : http://127.0.0.1:${actualPort}/`);
console.log(`Store dir    : ${storeDir}`);
console.log(
  `Restored     : ${node.bridge.peers.size} peer(s), ${node.bridge.names.size} name(s), ${node.bridge.attestations.size} attestation(s)`,
);
console.log(`Bundle       : @gen2/node (protocol + storage + security + identity)`);

const gossipMs = Number(process.env.GEN2_GOSSIP_MS ?? 30_000);
if (seedUrls.length > 0) {
  const round = await node.bridge.gossipRound();
  console.log(
    `Gossip: contacted ${round.contacted} peer(s), learned ${round.learned} new, ` +
      `now knows ${node.bridge.peers.size} peer(s)`,
  );
  console.log(`Seeding from peers: ${seedUrls.join(', ')}`);
  for (const peer of seedUrls) {
    try {
      const res = await fetch(`${peer}/api/cids`);
      if (res.ok) {
        const body = (await res.json()) as { cids?: string[] };
        for (const cid of body.cids ?? []) {
          if (node.bridge.store.has(cid)) continue;
          const mirrorRes = await fetch(`http://127.0.0.1:${actualPort}/api/mirror`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ origin: peer, cid }),
          });
          if (mirrorRes.ok) console.log(`  mirrored ${cid}`);
        }
      }
    } catch (err) {
      console.warn(`  peer unreachable: ${peer} (${err instanceof Error ? err.message : err})`);
    }
  }
}

node.bridge.startGossip(gossipMs);
if (gossipMs > 0) console.log(`Gossip + auto-replication every ${gossipMs}ms (GEN2_GOSSIP_MS=0 disables)`);
console.log(`Replication factor: ${node.bridge.replicationFactor} copies per cid`);
console.log(
  process.env.GEN2_UDP === '0'
    ? 'G2TP transport: off (GEN2_UDP=0)'
    : `G2TP transport: udp/${process.env.GEN2_UDP_PORT ?? 4547} (GEN2's own protocol)`,
);
console.log(
  process.env.GEN2_LAN === '0'
    ? 'LAN discovery: off (GEN2_LAN=0)'
    : 'LAN discovery: on — nearby GEN2 nodes find each other offline',
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    console.log(`\nReceived ${signal}, shutting down.`);
    node.close().then(() => process.exit(0));
  });
}

if (process.send) process.send('ready');