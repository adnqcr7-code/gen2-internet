import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';
import { createIdentity, signByteContent, verifySignedContent } from '../../packages/identity/src/index.ts';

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

let node: Running;

before(async () => {
  node = await runBridge({ publishLimit: 100 });
});

after(async () => {
  await node.close();
});

describe('publish-and-find', () => {
  test('author signs content, publishes it, reader finds + verifies', async () => {
    const author = await createIdentity('ada');
    const bytes = new TextEncoder().encode(
      JSON.stringify({ msg: 'vernam hello', by: 'ada' }),
    );
    const signed = await signByteContent(bytes, author, author.secretKey);

    const pub = await fetch(`${node.base}/api/publish`, {
      method: 'POST',
      body: bytes,
    });
    assert.equal(pub.status, 201);
    const { cid } = (await pub.json()) as { cid: string };

    const res = await fetch(`${node.base}/c/${cid}`);
    assert.equal(res.status, 200);
    const found = new Uint8Array(await res.arrayBuffer());

    // Integrity: raw bytes must hash to the cid, and match what we sent.
    assert.deepEqual(found, bytes);

    // Provenance: the message is signed by the did that published it.
    const verified = await verifySignedContent({
      bytes: found,
      did: signed.did,
      signature: signed.signature,
    });
    assert.equal(verified.ok, true);
  });

  test('same content addresses to the same cid on a second node', async () => {
    const second = await runBridge({ publishLimit: 100 });
    try {
      const payload = 'deterministic addressing';
      const a = await fetch(`${node.base}/api/publish`, {
        method: 'POST',
        body: payload,
      });
      const b = await fetch(`${second.base}/api/publish`, {
        method: 'POST',
        body: payload,
      });
      const cidA = ((await a.json()) as { cid: string }).cid;
      const cidB = ((await b.json()) as { cid: string }).cid;
      assert.equal(cidA, cidB);
    } finally {
      await second.close();
    }
  });

  test('finding a cid that was never published 404s', async () => {
    const missing = `g2${'c'.repeat(52)}`;
    const res = await fetch(`${node.base}/c/${missing}`);
    assert.equal(res.status, 404);
  });
});