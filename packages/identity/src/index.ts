// Identity module: index.ts
export {
  createIdentity,
  identityFromPublicKey,
  signByteContent,
} from './identity.ts';
export { generateKeyPair, ed25519Sign, ed25519Verify, type KeyPair } from './keypair.ts';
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
} from './types.ts';export {
  createNameRecord,
  verifyNameRecord,
  canonicalNameBytes,
  isValidName,
  NameStore,
  MAX_NAMES_PER_MESSAGE,
  type NameRecord,
  type NameVerifyResult,
  type NameAcceptResult,
} from './names.ts';
export {
  createProfileRecord,
  verifyProfileRecord,
  canonicalProfileBytes,
  isValidUsername,
  ProfileStore,
  MAX_PROFILES_PER_MESSAGE,
  type ProfileRecord,
} from './profile.ts';
