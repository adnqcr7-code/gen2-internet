import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  rankPeers,
  desiredHolders,
  validProvides,
} from '../../packages/storage/src/index.ts';
import { computeContentId } from '../../packages/protocol/src/index.ts';

const cid = computeContentId(new TextEncoder().encode('hello'));
const peers = ['http://a:1', 'http://b:2', 'http://c:3', 'http://d:4', 'http://e:5'];

describe('replication placement', () => {
  test('ranking is deterministic regardless of input order', () => {
    assert.deepEqual(rankPeers(cid, peers), rankPeers(cid, [...peers].reverse()));
    assert.deepEqual(rankPeers(cid, [...peers, peers[0]!]), rankPeers(cid, peers));
  });

  test('desired holders are the top-factor ranked peers', () => {
    const desired = desiredHolders(cid, peers, 3);
    assert.equal(desired.length, 3);
    assert.deepEqual(desired, rankPeers(cid, peers).slice(0, 3));
    assert.equal(new Set(desired).size, 3);
  });

  test('factor larger than the network returns everyone; 0 returns none', () => {
    assert.equal(desiredHolders(cid, peers.slice(0, 2), 3).length, 2);
    assert.deepEqual(desiredHolders(cid, peers, 0), []);
  });

  test('different cids spread across different holders', () => {
    const tops = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const c = computeContentId(new TextEncoder().encode(`content-${i}`));
      tops.add(desiredHolders(c, peers, 1)[0]!);
    }
    assert.ok(tops.size >= 3, `expected spread, got ${[...tops]}`);
  });

  test('validProvides keeps only real cids, deduped', () => {
    assert.deepEqual(validProvides([cid, cid, 'junk', 42, null]), [cid]);
    assert.deepEqual(validProvides('nope'), []);
    assert.deepEqual(validProvides(undefined), []);
  });
});
