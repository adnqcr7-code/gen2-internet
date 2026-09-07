import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from '../../packages/security/src/index.ts';

describe('rate-limit', () => {
  test('allows requests up to the limit', () => {
    const rl = new RateLimiter({ limit: 3, windowMs: 60_000 });
    assert.equal(rl.check('a').allowed, true);
    assert.equal(rl.check('a').allowed, true);
    assert.equal(rl.check('a').allowed, true);
    assert.equal(rl.check('a').allowed, false);
  });

  test('keys are tracked independently', () => {
    const rl = new RateLimiter({ limit: 2, windowMs: 60_000 });
    assert.equal(rl.check('a').allowed, true);
    assert.equal(rl.check('a').allowed, true);
    assert.equal(rl.check('b').allowed, true);
    assert.equal(rl.check('b').allowed, true);
    assert.equal(rl.check('b').allowed, false);
    assert.equal(rl.check('a').allowed, false);
  });

  test('remaining decreases and resets after the window', async () => {
    const rl = new RateLimiter({ limit: 1, windowMs: 20 });
    assert.equal(rl.check('k').remaining, 0);
    assert.equal(rl.check('k').allowed, false);
    await new Promise(r => setTimeout(r, 30));
    assert.equal(rl.check('k').allowed, true);
  });

  test('prune drops stale buckets', async () => {
    const rl = new RateLimiter({ limit: 5, windowMs: 20 });
    rl.check('x');
    assert.equal(rl.size, 1);
    await new Promise(r => setTimeout(r, 30));
    rl.prune();
    assert.equal(rl.size, 0);
  });
});