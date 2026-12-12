import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';
import { NodeClient } from '../../packages/sdk/src/index.ts';
import { createIdentity, verifyProfileRecord, createProfileRecord } from '../../packages/identity/src/index.ts';

let server: Server; let base: string;
before(async () => {
  const bridge = new Bridge({ publishLimit: 100 });
  server = bridge.listen(0);
  await new Promise<void>(r => server.once('listening', r));
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === 'object' && a !== null ? a.port : 0}`;
});
after(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); });

describe('GEN2 accounts/profiles', () => {
  test('signed username shows in feed; forged profile rejected', async () => {
    const client = new NodeClient(base);
    const me = await createIdentity('adnan');
    await client.publishProfile({ did: me.did, username: 'adnan' }, me.secretKey);
    await client.publishSigned(new TextEncoder().encode('hello'), { did: me.did, title: 'First post' }, me.secretKey);
    const feed = await (await fetch(`${base}/api/feed`)).json() as any;
    assert.equal(feed.profiles[me.did].username, 'adnan');

    const other = await createIdentity('fake');
    const forged = createProfileRecord({ did: me.did, username: 'hacked' }, other.secretKey);
    assert.equal(verifyProfileRecord(forged).ok, false);
    const res = await fetch(`${base}/api/profiles`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(forged) });
    assert.equal(res.status, 400);
  });
});
