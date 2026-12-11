import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';
import { NodeClient } from '../../packages/sdk/src/index.ts';
import { createIdentity } from '../../packages/identity/src/index.ts';

let server: Server;
let base: string;

before(async () => {
  const bridge = new Bridge({ publishLimit: 100 });
  server = bridge.listen(0);
  await new Promise<void>(resolve => server.once('listening', resolve));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr !== null ? addr.port : 0}`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
});

describe('GEN2 video', () => {
  test('multi-chunk video streams with range requests', async () => {
    const me = await createIdentity('adnan');
    const client = new NodeClient(base);
    const bytes = new Uint8Array(700_000); // 3 chunks
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 253;
    const { manifestCid, chunks } = await client.publishVideo(
      bytes,
      { did: me.did, title: 'big video' },
      me.secretKey,
    );
    assert.equal(chunks, 3);

    const full = await fetch(`${base}/stream/${manifestCid}`);
    assert.equal(full.status, 200);
    assert.equal(full.headers.get('content-type'), 'video/mp4');
    assert.deepEqual(new Uint8Array(await full.arrayBuffer()), bytes);

    // Range crossing a chunk boundary.
    const range = await fetch(`${base}/stream/${manifestCid}`, {
      headers: { Range: 'bytes=262000-262500' },
    });
    assert.equal(range.status, 206);
    assert.deepEqual(
      new Uint8Array(await range.arrayBuffer()),
      bytes.subarray(262000, 262501),
    );

    const bad = await fetch(`${base}/stream/${manifestCid}`, {
      headers: { Range: 'bytes=9999999-' },
    });
    assert.equal(bad.status, 416);
  });
});
