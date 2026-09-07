import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { RoutingTable } from '../../packages/discovery/src/index.ts';

describe('routing table (observational cid -> peers)', () => {
  test('records which peer holds a cid', () => {
    const table = new RoutingTable();
    table.associate('g2aaa', 'http://a:1');
    assert.ok(table.has('g2aaa'));
    assert.deepEqual(table.peersFor('g2aaa'), ['http://a:1']);
  });

  test('stores multiple peers per cid in insertion order', () => {
    const table = new RoutingTable();
    table.associate('g2cid', 'http://a:1');
    table.associate('g2cid', 'http://b:2');
    assert.deepEqual(table.peersFor('g2cid'), ['http://a:1', 'http://b:2']);
    assert.deepEqual(table.cidsFor('http://b:2'), ['g2cid']);
  });

  test('associate reports whether the entry is new', () => {
    const table = new RoutingTable();
    assert.equal(table.associate('g2x', 'http://a:1'), true);
    assert.equal(table.associate('g2x', 'http://a:1'), false);
    assert.equal(table.associate('g2x', 'http://b:2'), true);
  });

  test('forget removes one peer but keeps the cid if others remain', () => {
    const table = new RoutingTable();
    table.associate('g2x', 'http://a:1');
    table.associate('g2x', 'http://b:2');
    assert.ok(table.forget('g2x', 'http://a:1'));
    assert.deepEqual(table.peersFor('g2x'), ['http://b:2']);
    assert.equal(table.size, 1);
  });

  test('forget drops the cid when the last peer leaves', () => {
    const table = new RoutingTable();
    table.associate('g2x', 'http://a:1');
    assert.ok(table.forget('g2x', 'http://a:1'));
    assert.ok(!table.has('g2x'));
    assert.equal(table.size, 0);
  });

  test('forget on unknown keys is a no-op', () => {
    const table = new RoutingTable();
    assert.equal(table.forget('g2missing', 'http://a:1'), false);
  });

  test('routes lists all cid -> peers hints', () => {
    const table = new RoutingTable();
    table.associate('g2a', 'http://a:1');
    table.associate('g2b', 'http://a:1');
    table.associate('g2b', 'http://b:2');
    const routes = table.routes();
    assert.ok(Array.isArray(routes));
    assert.equal(routes.length, 2);
    const byCid = new Map(routes.map(r => [r.cid, r.peers]));
    assert.deepEqual(byCid.get('g2a'), ['http://a:1']);
    assert.deepEqual(byCid.get('g2b'), ['http://a:1', 'http://b:2']);
  });

  test('clear empties the table', () => {
    const table = new RoutingTable();
    table.associate('g2a', 'http://a:1');
    table.clear();
    assert.equal(table.size, 0);
    assert.deepEqual(table.routes(), []);
  });
});