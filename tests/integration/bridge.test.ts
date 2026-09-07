import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';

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

let main: Running;

before(async () => {
  main = await runBridge({ publishLimit: 3, publishWindowMs: 60_000 });
});

after(async () => {
  await main.close();
});

describe('bridge (http)', () => {
  test('health returns ok', async () => {
    const res = await fetch(`${main.base}/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });

  test('publish returns a content address', async () => {
    const body = JSON.stringify({ hello: 'gen2' });
    const res = await fetch(`${main.base}/api/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(res.status, 201);
    const json = (await res.json()) as { cid: string; url: string; size: number };
    assert.match(json.cid, /^g2[a-z2-7]{52}$/);
    assert.equal(json.url, `/c/${json.cid}`);
    assert.equal(json.size, Buffer.byteLength(body));
    assert.equal(res.headers.get('x-ratelimit-remaining'), '2');
  });

  test('retrieved bytes match the published payload', async () => {
    const payload = 'persistent-blob';
    const pub = await fetch(`${main.base}/api/publish`, {
      method: 'POST',
      body: payload,
    });
    const { cid } = (await pub.json()) as { cid: string };
    const res = await fetch(`${main.base}/c/${cid}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('etag'), `"${cid}"`);
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(await res.text(), payload);
  });

  test('unknown cid is 404', async () => {
    const res = await fetch(`${main.base}/c/${'g2'.padEnd(54, 'b')}`);
    assert.equal(res.status, 404);
  });

  test('malformed cid is 400', async () => {
    const res = await fetch(`${main.base}/c/not-a-cid`);
    assert.equal(res.status, 400);
  });

  test('publishing floods the rate limit', async () => {
    const local = await runBridge({ publishLimit: 2, publishWindowMs: 60_000 });
    try {
      for (let i = 0; i < 2; i++) {
        const r = await fetch(`${local.base}/api/publish`, { method: 'POST', body: 'x' });
        assert.equal(r.status, 201);
      }
      const r3 = await fetch(`${local.base}/api/publish`, { method: 'POST', body: 'x' });
      assert.equal(r3.status, 429);
      assert.equal((await r3.json()).error, 'rate_limited');
    } finally {
      await local.close();
    }
  });

  test('publish over payload limit is 413', async () => {
    const local = await runBridge({ maxPayloadBytes: 8 });
    try {
      const res = await fetch(`${local.base}/api/publish`, {
        method: 'POST',
        body: '123456789',
      });
      assert.equal(res.status, 413);
      assert.equal((await res.json()).error, 'payload_too_large');
    } finally {
      await local.close();
    }
  });

  test('unknown route is 404', async () => {
    const res = await fetch(`${main.base}/nothing`, { method: 'POST' });
    assert.equal(res.status, 404);
  });
});