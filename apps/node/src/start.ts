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

const node = new Gen2Node({ backend: new FileStore(storeDir) });
const actualPort = await node.listen(port);

console.log(`GEN2 node listening on http://127.0.0.1:${actualPort}`);
console.log(`Browser UI   : http://127.0.0.1:${actualPort}/`);
console.log(`Store dir    : ${storeDir}`);
console.log(`Bundle       : @gen2/node (protocol + storage + security + identity)`);

if (seedUrls.length > 0) {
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

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    console.log(`\nReceived ${signal}, shutting down.`);
    node.close().then(() => process.exit(0));
  });
}

if (process.send) process.send('ready');