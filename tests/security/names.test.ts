import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createIdentity,
  createNameRecord,
  verifyNameRecord,
  NameStore,
} from '../../packages/identity/src/index.ts';
import { computeContentId } from '../../packages/protocol/src/index.ts';

const cid1 = computeContentId(new TextEncoder().encode('v1'));
const cid2 = computeContentId(new TextEncoder().encode('v2'));

describe('signed names', () => {
  test('owner can sign a name -> cid record that verifies', async () => {
    const me = await createIdentity('ada');
    const record = createNameRecord(
      { name: 'blog', did: me.did, cid: cid1, seq: 1 },
      me.secretKey,
    );
    const result = verifyNameRecord(record);
    assert.ok(result.ok);
  });

  test('tampering with the cid breaks the signature', async () => {
    const me = await createIdentity();
    const record = createNameRecord(
      { name: 'blog', did: me.did, cid: cid1, seq: 1 },
      me.secretKey,
    );
    const forged = { ...record, cid: cid2 };
    const result = verifyNameRecord(forged);
    assert.ok(!result.ok && result.reason === 'signature_mismatch');
  });

  test('someone else cannot sign for your did', async () => {
    const me = await createIdentity();
    const attacker = await createIdentity();
    const record = createNameRecord(
      { name: 'blog', did: me.did, cid: cid2, seq: 99 },
      attacker.secretKey,
    );
    assert.ok(!verifyNameRecord(record).ok);
  });

  test('store keeps highest seq; replay and conflict are rejected', async () => {
    const me = await createIdentity();
    const store = new NameStore();
    const v1 = createNameRecord({ name: 'blog', did: me.did, cid: cid1, seq: 1 }, me.secretKey);
    const v2 = createNameRecord({ name: 'blog', did: me.did, cid: cid2, seq: 2 }, me.secretKey);
    assert.ok(store.accept(v1).accepted);
    assert.ok(store.accept(v2).accepted);
    assert.equal(store.get(me.did, 'blog')?.cid, cid2);
    const replay = store.accept(v1);
    assert.ok(!replay.accepted && replay.reason === 'stale_seq');
    const conflict = createNameRecord({ name: 'blog', did: me.did, cid: cid1, seq: 2 }, me.secretKey);
    const clash = store.accept(conflict);
    assert.ok(!clash.accepted && clash.reason === 'seq_conflict');
    const again = store.accept(v2);
    assert.ok(again.accepted && !again.updated);
  });

  test('same name under different dids coexists', async () => {
    const a = await createIdentity();
    const b = await createIdentity();
    const store = new NameStore();
    store.accept(createNameRecord({ name: 'blog', did: a.did, cid: cid1, seq: 1 }, a.secretKey));
    store.accept(createNameRecord({ name: 'blog', did: b.did, cid: cid2, seq: 1 }, b.secretKey));
    assert.equal(store.size, 2);
    assert.equal(store.get(a.did, 'blog')?.cid, cid1);
    assert.equal(store.get(b.did, 'blog')?.cid, cid2);
  });

  test('invalid names and records are rejected', async () => {
    const me = await createIdentity();
    assert.throws(
      () => createNameRecord({ name: 'Bad Name!', did: me.did, cid: cid1, seq: 1 }, me.secretKey),
      TypeError,
    );
    assert.ok(!verifyNameRecord(null).ok);
    assert.ok(!verifyNameRecord({ name: 'blog' }).ok);
  });
});
