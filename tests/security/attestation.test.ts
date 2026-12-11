import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createIdentity } from '../../packages/identity/src/index.ts';
import {
  createAttestation,
  verifyAttestation,
  AttestationStore,
} from '../../packages/provenance/src/index.ts';
import { computeContentId } from '../../packages/protocol/src/index.ts';

const cid = computeContentId(new TextEncoder().encode('my work'));

describe('signed publishing attestations', () => {
  test('author claim verifies, including AI disclosure', async () => {
    const me = await createIdentity();
    const a = createAttestation(
      { cid, did: me.did, aiAssisted: true, note: 'edited with AI help' },
      me.secretKey,
    );
    const result = verifyAttestation(a);
    assert.ok(result.ok);
    assert.equal(result.ok && result.attestation.aiAssisted, true);
  });

  test('flipping the AI disclosure breaks the signature', async () => {
    const me = await createIdentity();
    const a = createAttestation({ cid, did: me.did, aiAssisted: true }, me.secretKey);
    assert.ok(!verifyAttestation({ ...a, aiAssisted: false }).ok);
  });

  test('claiming someone else\'s work under their did fails', async () => {
    const victim = await createIdentity();
    const attacker = await createIdentity();
    const a = createAttestation({ cid, did: victim.did }, attacker.secretKey);
    const result = verifyAttestation(a);
    assert.ok(!result.ok && result.reason === 'signature_mismatch');
  });

  test('store dedupes per (cid, did) and keeps the newest claim', async () => {
    const me = await createIdentity();
    const store = new AttestationStore();
    const first = createAttestation({ cid, did: me.did, createdAt: 1000 }, me.secretKey);
    const updated = createAttestation(
      { cid, did: me.did, aiAssisted: true, createdAt: 2000 },
      me.secretKey,
    );
    assert.ok(store.accept(first).accepted);
    const again = store.accept(first);
    assert.ok(again.accepted && !again.updated);
    assert.ok(store.accept(updated).accepted);
    assert.equal(store.size, 1);
    assert.equal(store.forCid(cid)[0]?.aiAssisted, true);
  });
});
