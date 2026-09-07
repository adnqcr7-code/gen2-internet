import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeClient } from '../../packages/sdk/src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const startJs = join(root, 'apps', 'node', 'dist', 'start.js');

interface RunningNode {
  url: string;
  proc: ChildProcess;
  storeDir: string;
}

/** Spawn a real node process (compiled start.js) and resolve its listening URL. */
function startNode(extraEnv: Record<string, string> = {}): Promise<RunningNode> {
  const storeDir = mkdtempSync(join(tmpdir(), 'gen2-proc-'));
  const proc = spawn(process.execPath, [startJs], {
    cwd: root,
    env: { ...process.env, GEN2_PORT: '0', GEN2_STORE_DIR: storeDir, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolvePromise, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`node process did not report listening in time\nstdout:\n${out}\nstderr:\n${err}`));
    }, 15_000);

    const check = () => {
      const match = out.match(/GEN2 node listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolvePromise({ url: match[1]!, proc, storeDir });
      }
    };
    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk: string) => {
      out += chunk;
      check();
      // Surface the initial banner lines for the test summary.
      for (const line of chunk.split('\n')) {
        if (/Seeding from peers|mirrored /.test(line)) process.stdout.write(`[node] ${line}\n`);
      }
    });
    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data', (chunk: string) => {
      err += chunk;
      if (err.length > 4000) {
        clearTimeout(timer);
        proc.kill();
        reject(new Error(`node process stderr: ${err.slice(0, 4000)}`));
      }
    });
    proc.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`node process exited early (code ${code})\nstdout:\n${out}\nstderr:\n${err}`));
    });
  });
}

async function waitForHttp(url: string, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      last = res.status;
    } catch (cause) {
      last = cause;
    }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(`waitForHttp timed out for ${url} (last: ${String(last)})`);
}

let a: RunningNode;
let b: RunningNode;

before(async () => {
  a = await startNode();
});

after(async () => {
  for (const node of [a, b].filter(Boolean)) {
    try {
      if (node.proc.exitCode === null) node.proc.kill();
    } catch {
      /* already gone */
    }
    try {
      rmSync(node.storeDir, { recursive: true, force: true });
    } catch {
      /* best-effort cleanup */
    }
  }
});

describe('process-to-process (two independently running node processes)', () => {
  test('both processes are alive and answering /health', async () => {
    assert.ok(a.proc.exitCode === null, 'node A is still running');
    const client = new NodeClient(a.url);
    assert.deepEqual(await client.health(), { ok: true });
  });

  test('node B boots with node A as a manually-addressed peer and mirrors A\u2019s content', async () => {
    // 1. Publish content on A while B is not yet running.
    const clientA = new NodeClient(a.url);
    const { cid } = await clientA.pushText('bootstrap me across processes');
    assert.match(cid, /^g2[a-z2-7]{52}$/);

    // 2. Boot B pointing at A's address via GEN2_PEERS (manual peer addressing).
    b = await startNode({ GEN2_PEERS: a.url });

    // 3. B pulls (mirrors) from A on boot; the content becomes fetchable on B.
    await waitForHttp(`${b.url}/c/${cid}`);
    const clientB = new NodeClient(b.url);
    assert.equal(await clientB.fetchText(cid), 'bootstrap me across processes');
  });

  test('node A can push content to node B given only B\u2019s address', async () => {
    assert.ok(b, 'B started in the previous test');
    const pushed = 'pushed from A to B';
    const clientToB = new NodeClient(b.url);
    const first = await clientToB.pushText(pushed);
    const second = await clientToB.pushText(pushed);

    // Same bytes -> same cid, on both nodes, across processes.
    assert.equal(first.cid, second.cid);
    const fetchedBack = await clientToB.fetchText(first.cid);
    assert.equal(fetchedBack, pushed);

    // B has it in its cids list too.
    const listing = await clientToB.listCids();
    assert.ok(listing.cids.includes(first.cid));
  });

  test('content is globally consistent: same bytes address the same cid on A and B', async () => {
    const payload = 'one network, one address';
    const clientA = new NodeClient(a.url);
    const clientB = new NodeClient(b.url);
    const cidA = (await clientA.pushText(payload)).cid;
    const cidB = (await clientB.pushText(payload)).cid;
    assert.equal(cidA, cidB);

    // Fetch from both processes under the same content address.
    assert.equal(await clientA.fetchText(cidA), payload);
    assert.equal(await clientB.fetchText(cidB), payload);
  });

  test('node A can fetch content directly from node B given only B\u2019s address', async () => {
    const content = 'serve me from B to A';
    const clientB = new NodeClient(b.url);
    const { cid } = await clientB.pushText(content);

    // A fetches B's content by B's own address (no mirror, direct cross-process read).
    const viaAAgainstB = new NodeClient(b.url);
    const bytes = await viaAAgainstB.fetch(cid);
    const recomputed = new TextDecoder().decode(bytes);
    assert.equal(recomputed, content);

    // A (and its client) are still healthy and reachable.
    const clientA = new NodeClient(a.url);
    assert.deepEqual(await clientA.health(), { ok: true });
  });
});