import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { Bridge } from '../../apps/node/src/index.ts';

interface Running {
  server: Server;
  base: string;
  close(): Promise<void>;
}

function runBridge(): Promise<Running> {
  return new Promise((resolve, reject) => {
    const bridge = new Bridge({ publishLimit: 100 });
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
  node = await runBridge();
});

after(async () => {
  await node.close();
});

describe('browser-ui', () => {
  test('GET / serves the GEN2 Browser shell', async () => {
    const res = await fetch(`${node.base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    const html = await res.text();
    assert.ok(html.includes('id="app"'), 'shell mounts into #app');
    assert.ok(html.includes('/ui/main.js'), 'shell loads the client entry');
    assert.ok(html.includes('/ui/styles.css'), 'shell loads the client styles');
    assert.ok(html.includes('GEN2 Browser'), 'shell is branded');
  });

  test('GET /ui/main.js serves the compiled client entry', async () => {
    const res = await fetch(`${node.base}/ui/main.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /javascript/);
    const js = await res.text();
    assert.ok(js.includes('./app.js'), 'entry imports the app shell module');
    assert.ok(js.includes('#app'), 'entry mounts into #app');
  });

  test('GET /ui/styles.css serves concatenated client styles', async () => {
    const res = await fetch(`${node.base}/ui/styles.css`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/css/);
    const css = await res.text();
    assert.ok(css.includes('--accent'), 'theme tokens are present');
    assert.ok(css.includes('.g2-card'), 'component styles are present');
  });

  test('nested client modules are servable', async () => {
    const res = await fetch(`${node.base}/ui/components/address-bar.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /javascript/);
  });

  test('directory traversal is rejected', async () => {
    const res = await fetch(`${node.base}/ui/..%2fbridge.js`);
    assert.equal(res.status, 404);
  });

  test('unknown UI asset is a JSON 404', async () => {
    const res = await fetch(`${node.base}/ui/does-not-exist.js`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'not_found' });
  });

  test('API routes still work alongside the UI', async () => {
    const health = await fetch(`${node.base}/health`);
    assert.equal(health.status, 200);
    const pub = await fetch(`${node.base}/api/publish`, {
      method: 'POST',
      body: 'ui coexistence probe',
    });
    assert.equal(pub.status, 201);
  });
});
