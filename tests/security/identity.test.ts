import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createIdentity,
  generateKeyPair,
  identityFromPublicKey,
  isDid,
  didFromPublicKey,
  publicKeyFromDid,
  signContent,
  verifySignature,
  signByteContent,
  verifySignedContent,
} from '../../packages/identity/src/index.ts';
import { TextEncoder } from 'node:util';

const encoder = new TextEncoder();

describe('identity', () => {
  test('generateKeyPair produces a valid Ed25519 pair', () => {
    const { publicKey, secretKey } = generateKeyPair();
    assert.equal(publicKey.byteLength, 32);
    assert.equal(secretKey.byteLength, 32);
  });

  test('did is derived from the public key and round-trips', () => {
    const { publicKey } = generateKeyPair();
    const did = didFromPublicKey(publicKey);
    assert.ok(isDid(did));
    assert.equal(did.startsWith('did:gen2:'), true);
    assert.deepEqual(publicKeyFromDid(did), publicKey);
  });

  test('createIdentity gives a usable identity', async () => {
    const id = await createIdentity('test-user');
    assert.ok(isDid(id.did));
    assert.equal(id.label, 'test-user');
    assert.equal(id.publicKey.byteLength, 32);
    assert.equal(id.secretKey.byteLength, 32);
  });

  test('sign + verify round-trips for valid content', async () => {
    const { publicKey, secretKey } = generateKeyPair();
    const bytes = encoder.encode('hello gen2');
    const sig = await signContent(bytes, secretKey);
    assert.equal(sig.byteLength, 64);
    assert.equal(await verifySignature(bytes, sig, publicKey), true);
  });

  test('a tampered payload fails verification', async () => {
    const { publicKey, secretKey } = generateKeyPair();
    const bytes = encoder.encode('authentic');
    const sig = await signContent(bytes, secretKey);
    const tampered = encoder.encode('authentic!');
    assert.equal(await verifySignature(tampered, sig, publicKey), false);
  });

  test('a wrong key fails verification', async () => {
    const { secretKey } = generateKeyPair();
    const other = generateKeyPair();
    const bytes = encoder.encode('who am i');
    const sig = await signContent(bytes, secretKey);
    assert.equal(await verifySignature(bytes, sig, other.publicKey), false);
  });

  test('signByteContent wraps bytes with did + signature', async () => {
    const identity = await createIdentity();
    const bytes = encoder.encode(JSON.stringify({ k: 'v' }));
    const signed = await signByteContent(bytes, identity, identity.secretKey);
    assert.equal(signed.did, identity.did);
    assert.equal(signed.signature.byteLength, 64);
    assert.deepEqual(signed.bytes, bytes);
  });

  test('verifySignedContent accepts a good signature', async () => {
    const identity = await createIdentity();
    const signed = await signByteContent(encoder.encode('ok'), identity, identity.secretKey);
    const result = await verifySignedContent(signed);
    assert.equal(result.ok, true);
  });

  test('verifySignedContent rejects a tampered signature', async () => {
    const identity = await createIdentity();
    const signed = await signByteContent(encoder.encode('ok'), identity, identity.secretKey);
    signed.bytes = encoder.encode('evil');
    const result = await verifySignedContent(signed);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'signature_mismatch');
  });

  test('verifySignedContent rejects an unknown did', async () => {
    const result = await verifySignedContent({
      bytes: encoder.encode('x'),
      did: 'not-a-did',
      signature: new Uint8Array(64),
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'invalid_did');
  });

  test('identityFromPublicKey reconstructs an identity', () => {
    const { publicKey } = generateKeyPair();
    const id = identityFromPublicKey(publicKey, 'reader');
    assert.equal(id.did, didFromPublicKey(publicKey));
    assert.equal(id.label, 'reader');
  });
});