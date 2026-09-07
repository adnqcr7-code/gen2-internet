/** Signature verification: check a SignedContent against its did. */

import type { PublicKeyBytes, SignedContent, VerificationResult } from './types.ts';
import { isDid, publicKeyFromDid } from './did.ts';
import { verifySignature } from './signing.ts';

export interface VerificationOptions {
  /** Optional caller-supplied public key; overrides deriving from did. */
  publicKey?: PublicKeyBytes;
}

/** Verify a SignedContent end-to-end: did shape + signature over bytes. */
export async function verifySignedContent(
  signed: SignedContent,
  options: VerificationOptions = {},
): Promise<VerificationResult> {
  if (!isDid(signed.did)) {
    return { ok: false, reason: 'invalid_did' };
  }
  if (signed.signature.byteLength !== 64) {
    return { ok: false, reason: 'invalid_signature_length' };
  }
  let publicKey = options.publicKey;
  if (!publicKey) {
    try {
      publicKey = publicKeyFromDid(signed.did);
    } catch {
      return { ok: false, reason: 'invalid_did' };
    }
  }
  const valid = await verifySignature(signed.bytes, signed.signature, publicKey);
  return valid ? { ok: true } : { ok: false, reason: 'signature_mismatch' };
}