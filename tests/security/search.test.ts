import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createIdentity } from '../../packages/identity/src/index.ts';
import {
  createAttestation,
  verifyAttestation,
  searchAttestations,
} from '../../packages/provenance/src/index.ts';
import { computeContentId } from '../../packages/protocol/src/index.ts';

const cid = (s: string) => computeContentId(new TextEncoder().encode(s));

describe('search over signed metadata', () => {
  test('title/tags are inside the signature', async () => {
    const me = await createIdentity();
    const a = createAttestation(
      { cid: cid('x'), did: me.did, title: 'Lo-fi beats', tags: ['Music', 'lofi'] },
      me.secretKey,
    );
    assert.deepEqual(a.tags, ['music', 'lofi']);
    assert.ok(verifyAttestation(a).ok);
    assert.ok(!verifyAttestation({ ...a, title: 'Free money' }).ok);
    assert.ok(!verifyAttestation({ ...a, tags: ['music', 'spam'] }).ok);
  });

  test('pre-search (v1) attestations still verify', async () => {
    const me = await createIdentity();
    const a = createAttestation({ cid: cid('old'), did: me.did }, me.secretKey);
    assert.ok(verifyAttestation(a).ok);
  });

  test('exact tag outranks title word; every term must match', async () => {
    const me = await createIdentity();
    const tagged = createAttestation(
      { cid: cid('a'), did: me.did, title: 'Chill mix', tags: ['lofi'], createdAt: 1000 },
      me.secretKey,
    );
    const titled = createAttestation(
      { cid: cid('b'), did: me.did, title: 'Lofi dreams', createdAt: 2000 },
      me.secretKey,
    );
    const hits = searchAttestations([titled, tagged], 'lofi');
    assert.equal(hits[0]?.attestation.cid, tagged.cid);
    assert.equal(searchAttestations([tagged, titled], 'lofi jazz').length, 0);
    assert.equal(searchAttestations([tagged], '').length, 0);
  });
});
