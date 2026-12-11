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

describe('GEN2 comments', () => {
  test('signed replies thread under a post and stay out of the feed', async () => {
    const client = new NodeClient(base);
    const adnan = await createIdentity('adnan');
    const bro = await createIdentity('bro');
    const { cid } = await client.publishSigned(
      new TextEncoder().encode('my video'),
      { did: adnan.did, title: 'First video', tags: ['video'] },
      adnan.secretKey,
    );
    await client.reply(cid, 'this is sick bro', { did: bro.did }, bro.secretKey);
    await client.reply(cid, 'thanks! part 2 soon', { did: adnan.did }, adnan.secretKey);

    const { replies } = await client.replies(cid);
    assert.equal(replies.length, 2);
    assert.equal(replies[0]?.text, 'this is sick bro');
    assert.equal(replies[0]?.did, bro.did);
    assert.equal(replies[1]?.text, 'thanks! part 2 soon');

    const feed = await (await fetch(`${base}/api/feed`)).json() as {
      posts: { cid: string; replies: number }[];
    };
    assert.equal(feed.posts.length, 1, 'replies do not flood the feed');
    assert.equal(feed.posts[0]?.replies, 2);
  });
});
