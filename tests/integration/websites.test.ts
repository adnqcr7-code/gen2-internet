import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';
import { NodeClient } from '../../packages/sdk/src/index.ts';
import { createIdentity } from '../../packages/identity/src/index.ts';

interface Running {
  bridge: Bridge;
  server: Server;
  base: string;
  close(): Promise<void>;
}

function runBridge(opts: ConstructorParameters<typeof Bridge>[0] = {}): Promise<Running> {
  return new Promise((resolve, reject) => {
    const bridge = new Bridge({ publishLimit: 100, ...opts });
    const server = bridge.listen(0);
    server.once('error', reject);
    server.once('listening', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      resolve({
        bridge,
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

let a: Running;
let b: Running;

before(async () => {
  a = await runBridge();
  b = await runBridge({ peers: [a.base] });
  await b.bridge.gossipRound();
  await a.bridge.gossipRound();
});

describe('GEN2 websites', () => {
  after(async () => {
    await Promise.allSettled([a.close(), b.close()]);
  });

  test('site published on A serves from B at the signed name', async () => {
    const me = await createIdentity('adnan');
    const client = new NodeClient(a.base);
    const enc = new TextEncoder();
    const { url } = await client.publishSite(
      {
        'index.html': enc.encode('<h1>hello gen2</h1><link rel="stylesheet" href="style.css">'),
        'style.css': enc.encode('h1 { color: mintcream; }'),
      },
      { name: 'mysite', did: me.did, seq: 1 },
      me.secretKey,
    );
    assert.ok(url.includes('/s/'));
    await b.bridge.gossipRound();

    const siteBase = `${b.base}/s/${encodeURIComponent(me.did)}/mysite`;
    const home = await fetch(`${siteBase}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await home.text(), /hello gen2/);
    assert.match(home.headers.get('content-security-policy') ?? '', /sandbox/);

    const css = await fetch(`${siteBase}/style.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type') ?? '', /text\/css/);

    const missing = await fetch(`${siteBase}/nope.html`);
    assert.equal(missing.status, 404);

    // Update the site: seq 2, B follows the signed name.
    await client.publishSite(
      { 'index.html': enc.encode('<h1>v2</h1>') },
      { name: 'mysite', did: me.did, seq: 2 },
      me.secretKey,
    );
    await b.bridge.gossipRound();
    const updated = await fetch(`${siteBase}/`);
    assert.match(await updated.text(), /v2/);
  });

  test('name pointing at non-site content is not_a_site', async () => {
    const me = await createIdentity();
    const client = new NodeClient(a.base);
    const { cid } = await client.pushText('just a post');
    await client.signAndPublishName(
      { name: 'post', did: me.did, cid, seq: 1 },
      me.secretKey,
    );
    const res = await fetch(
      `${a.base}/s/${encodeURIComponent(me.did)}/post/`,
    );
    assert.equal(res.status, 404);
    assert.equal(((await res.json()) as { error: string }).error, 'not_a_site');
  });
});
