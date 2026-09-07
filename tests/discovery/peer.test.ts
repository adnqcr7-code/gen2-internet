import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parsePeerAddress, isPeerAddress } from '../../packages/discovery/src/index.ts';

describe('peer addressing (v1 manual)', () => {
  test('accepts a plain http origin', () => {
    const addr = parsePeerAddress('http://127.0.0.1:4545');
    assert.equal(addr, 'http://127.0.0.1:4545');
    assert.ok(isPeerAddress(addr));
  });

  test('accepts https', () => {
    const addr = parsePeerAddress('https://node.example.com');
    assert.equal(addr, 'https://node.example.com');
  });

  test('normalizes a trailing slash', () => {
    assert.equal(parsePeerAddress('http://x:1/'), 'http://x:1');
  });

  test('normalizes whitespace', () => {
    assert.equal(parsePeerAddress('  http://x:2  '), 'http://x:2');
  });

  test('lowercases default ports away from the origin', () => {
    assert.equal(parsePeerAddress('HTTP://localhost:80/'), 'http://localhost');
  });

  test('rejects non-http schemes', () => {
    for (const bad of ['ftp://host', 'ws://host', 'g2://host', 'file:///tmp']) {
      assert.throws(() => parsePeerAddress(bad), TypeError, `expected throw for ${bad}`);
      assert.ok(!isPeerAddress(bad));
    }
  });

  test('rejects empty and malformed input', () => {
    for (const bad of ['', '   ', 'localhost:4545', 'not a url', 'http://']) {
      assert.throws(() => parsePeerAddress(bad), TypeError, `expected throw for ${JSON.stringify(bad)}`);
    }
  });
});