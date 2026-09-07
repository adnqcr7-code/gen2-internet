import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  PeerRegistry,
  PeerResolver,
  parsePeerAddress,
} from '../../packages/discovery/src/index.ts';

describe('peer registry + resolver', () => {
  test('registering and looking up by local name', () => {
    const registry = new PeerRegistry();
    const addr = registry.add('alice', 'http://127.0.0.1:4545');
    assert.equal(addr, 'http://127.0.0.1:4545');
    assert.equal(registry.get('alice'), 'http://127.0.0.1:4545');
    assert.equal(registry.size, 1);
    assert.ok(registry.has('alice'));
  });

  test('dedupes identical addresses across names', () => {
    const registry = new PeerRegistry();
    registry.add('a', 'http://host:1');
    registry.add('b', 'http://host:1');
    assert.equal(registry.size, 2); // two names, one underlying address
    assert.deepEqual(registry.addresses(), ['http://host:1']);
  });

  test('removes by name', () => {
    const registry = new PeerRegistry();
    registry.add('a', 'http://host:1');
    assert.ok(registry.remove('a'));
    assert.ok(!registry.remove('a'));
    assert.equal(registry.size, 0);
  });

  test('list returns newest-first records', () => {
    const registry = new PeerRegistry();
    registry.add('a', 'http://host:1');
    registry.add('b', 'http://host:2');
    assert.deepEqual(registry.list(), [
      { name: 'b', address: 'http://host:2' },
      { name: 'a', address: 'http://host:1' },
    ]);
  });

  test('rejects empty names and bad addresses', () => {
    const registry = new PeerRegistry();
    assert.throws(() => registry.add('', 'http://host:1'), TypeError);
    assert.throws(() => registry.add('a', 'not-a-url'), TypeError);
  });

  test('resolver resolves a raw address without a registry', () => {
    const resolver = new PeerResolver();
    const out = resolver.resolve('https://node.example.com');
    assert.equal(out, 'https://node.example.com');
    assert.ok(resolver.canResolve('http://x:1'));
    assert.ok(!resolver.canResolve('unknown-name'));
  });

  test('resolver falls back to registry names', () => {
    const registry = new PeerRegistry();
    registry.add('bob', 'http://127.0.0.1:5555');
    const resolver = new PeerResolver(registry);
    assert.equal(resolver.resolve('bob'), 'http://127.0.0.1:5555');
    assert.equal(resolver.resolve('http://127.0.0.1:5555'), 'http://127.0.0.1:5555');
    assert.ok(!resolver.canResolve('nobody'));
  });

  test('resolver rejects unknown names', () => {
    const resolver = new PeerResolver();
    assert.throws(() => resolver.resolve('no-such-peer'));
    assert.throws(() => resolver.resolve(''), /invalid HTTP URL|unknown peer/);
  });

  test('resolved addresses are stable ParsePeerAddress peers', () => {
    const resolver = new PeerResolver();
    const out = resolver.resolve('  http://host:9/  ');
    assert.equal(out, 'http://host:9');
    assert.equal(out, parsePeerAddress('http://host:9'));
  });
});