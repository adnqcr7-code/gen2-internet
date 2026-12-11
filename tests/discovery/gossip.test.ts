import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { PeerBook, exchangePeers } from '../../packages/discovery/src/index.ts';

describe('PeerBook (gossip discovery)', () => {
  test('learns peers and ignores self + invalid addresses', () => {
    const book = new PeerBook({ self: 'http://me:1' });
    assert.ok(book.add('http://a:2', 'seed'));
    assert.ok(!book.add('http://a:2', 'gossip')); // already known
    assert.ok(!book.add('http://me:1', 'gossip')); // self
    assert.ok(!book.add('ftp://bad', 'gossip'));
    assert.ok(!book.add('not a url', 'gossip'));
    assert.ok(!book.add(undefined, 'gossip'));
    assert.equal(book.size, 1);
    assert.deepEqual(book.addresses(), ['http://a:2']);
  });

  test('merge accepts strings and {address} records, counts only new', () => {
    const book = new PeerBook({ self: 'http://me:1' });
    const learned = book.merge(
      ['http://a:2', { address: 'http://b:3' }, { address: 'junk' }, 42, 'http://me:1'],
      'gossip',
    );
    assert.equal(learned, 2);
    assert.equal(book.merge(['http://a:2']), 0);
    assert.equal(book.merge('not-an-array'), 0);
  });

  test('cap evicts gossip hearsay before manual/seed peers', () => {
    let t = 0;
    const book = new PeerBook({ maxPeers: 3, now: () => ++t });
    book.add('http://seed:1', 'seed');
    book.add('http://g1:1', 'gossip');
    book.add('http://g2:1', 'gossip');
    book.add('http://g3:1', 'gossip'); // over cap: oldest gossip goes
    assert.equal(book.size, 3);
    assert.ok(book.has('http://seed:1'));
    assert.ok(!book.has('http://g1:1'));
    assert.ok(book.has('http://g3:1'));
  });

  test('prune drops stale hearsay but keeps manual/seed peers', () => {
    let t = 1_000;
    const book = new PeerBook({ now: () => t });
    book.add('http://seed:1', 'seed');
    book.add('http://gossip:1', 'gossip');
    t += 10_000;
    assert.equal(book.prune(5_000), 1);
    assert.ok(book.has('http://seed:1'));
    assert.ok(!book.has('http://gossip:1'));
  });

  test('exchangePeers merges the reply and records failures', async () => {
    const book = new PeerBook({ self: 'http://me:1' });
    book.add('http://b:2', 'seed');
    book.add('http://dead:3', 'seed');
    const fetchFn = async (url: string) => {
      if (url.startsWith('http://dead:3')) throw new Error('down');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          self: 'http://b:2',
          peers: [{ address: 'http://a:4' }, { address: 'http://me:1' }],
        }),
      };
    };
    const round = await exchangePeers(book, { fetchFn: fetchFn as typeof fetch });
    assert.equal(round.contacted, 2);
    assert.equal(round.failed, 1);
    assert.equal(round.learned, 1); // only a:4 is new
    assert.ok(book.has('http://a:4'));
    const dead = book.list().find(p => p.address === 'http://dead:3');
    assert.equal(dead?.failures, 1);
  });
});
