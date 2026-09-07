/**
 * Quick-start: boot a local GEN2 node (HTTP bridge) on an ephemeral port,
 * publish a demo JSON document, and print the resulting content id/URL.
 *
 *   node apps/node/src/quickstart.ts
 */
import { Gen2Node } from './index.ts';

async function main(): Promise<void> {
  const node = new Gen2Node({ port: 0 });
  const port = await node.listen(0);
  const id = `quickstart-${process.pid}`;

  const demo = {
    id,
    title: 'Hello GEN2',
    body:
      'This document lives at a content address, not a server URL. ' +
      'Same bytes always produce the same cid.',
    ts: new Date().toISOString(),
  };

  const bytes = new TextEncoder().encode(JSON.stringify(demo));
  const cid = node.bridge.store.put(bytes);

  console.log(`GEN2 node listening on http://127.0.0.1:${port}`);
  console.log(`Published as: http://127.0.0.1:${port}/c/${cid}`);
  console.log(`Content id : ${cid}`);

  process.on('SIGINT', () => {
    node.close().then(() => process.exit(0));
  });
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});