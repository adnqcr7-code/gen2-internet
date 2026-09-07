// Identity module: index.ts
export {
  createIdentity,
  identityFromPublicKey,
  signByteContent,
} from './identity.ts';
export { generateKeyPair, type KeyPair } from './keypair.ts';
export { signContent, verifySignature } from './signing.ts';
export { didFromPublicKey, isDid, publicKeyFromDid, DID_PREFIX } from './did.ts';
export { verifySignedContent } from './verification.ts';
export type {
  Identity,
  PublicKeyBytes,
  SecretKeyBytes,
  SignatureBytes,
  SignedContent,
  VerificationResult,
} from './types.ts';