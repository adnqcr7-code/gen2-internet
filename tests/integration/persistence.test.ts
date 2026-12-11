import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Bridge } from '../../apps/node/src/index.ts';
import { createIdentity, createNameRecord } from '../../packages/identity/src/index.ts';
import { createAttestation } from '../../packages/provenance/src/index.ts';
import { computeContentId } from '../../packages/protocol/src/index.ts';

function stateFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'gen2-state-')), 'state.json');
}

describe('node state persistence', () => {
  test('peers, names and attestations survive a restart', async () => {
    const file = stateFile();
    const me = await createIdentity();
    const cid = computeContentId(new TextEncoder().encode('persist me'));

    const first = new Bridge({ stateFile: file });
    first.peers.add('http://127.0.0.1:4612', 'seed');
    first.names.accept(
      createNameRecord({ name: 'blog', did: me.did, cid, seq: 3 }, me.secretKey),
    );
    first.attestations.accept(
      createAttestation({ cid, did: me.did, aiAssisted: true }, me.secretKey),
    );
    first.saveStateNow();

    const restarted = new Bridge({ stateFile: file });
    assert.ok(restarted.peers.has('http://127.0.0.1:4612'));
    assert.equal(restarted.names.get(me.did, 'blog')?.cid, cid);
    assert.equal(restarted.names.get(me.did, 'blog')?.seq, 3);
    assert.equal(restarted.attestations.forCid(cid)[0]?.did, me.did);
    assert.equal(restarted.attestations.forCid(cid)[0]?.aiAssisted, true);
  });

  test('tampered state file cannot inject forged names or claims', async () => {
    const file = stateFile();
    const me = await createIdentity();
    const cid = computeContentId(new TextEncoder().encode('real'));
    const otherCid = computeContentId(new TextEncoder().encode('forged'));

    const first = new Bridge({ stateFile: file });
    first.names.accept(
      createNameRecord({ name: 'blog', did: me.did, cid, seq: 1 }, me.secretKey),
    );
    first.attestations.accept(
      createAttestation({ cid, did: me.did }, me.secretKey),
    );
    first.saveStateNow();

    // Attacker edits the file: point the name elsewhere, claim the content.
    const state = JSON.parse(readFileSync(file, 'utf8')) as {
      names: { cid: string }[];
      attestations: { cid: string }[];
    };
    state.names[0]!.cid = otherCid;
    state.attestations[0]!.cid = otherCid;
    writeFileSync(file, JSON.stringify(state));

    const restarted = new Bridge({ stateFile: file });
    assert.equal(restarted.names.size, 0, 'forged name rejected on load');
    assert.equal(restarted.attestations.size, 0, 'forged claim rejected on load');
  });

  test('corrupt or missing state file starts empty, never crashes', () => {
    const file = stateFile();
    writeFileSync(file, 'not json {{{');
    const bridge = new Bridge({ stateFile: file });
    assert.equal(bridge.names.size, 0);
    assert.equal(bridge.peers.size, 0);
    const missing = new Bridge({ stateFile: join(tmpdir(), 'gen2-nope', 'state.json') });
    assert.equal(missing.attestations.size, 0);
  });
});
