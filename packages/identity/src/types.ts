/** Core types for identity, keys, and signed content. */

/** Raw 32-byte Ed25519 public key. */
export type PublicKeyBytes = Uint8Array;

/** Raw 64-byte Ed25519 secret key (seed + suffix). */
export type SecretKeyBytes = Uint8Array;

/** Signature over content bytes. */
export type SignatureBytes = Uint8Array;

/** A decoded identity object, exposed in plain form for transport. */
export interface Identity {
  /** did:gen2:<base32(publicKey)> — the stable, key-derived identifier. */
  did: string;
  /** Raw public key bytes (32). */
  publicKey: PublicKeyBytes;
  /** Optional human-readable label/name. */
  label?: string;
}

/** A signed content envelope: bytes addressed by cid + identity signature. */
export interface SignedContent {
  /** The raw content bytes (what the cid hashes). */
  bytes: Uint8Array;
  /** did of the signer. */
  did: string;
  /** Ed25519 signature over the content bytes. */
  signature: SignatureBytes;
}

/** Result of verifying a SignedContent. */
export interface VerificationResult {
  ok: boolean;
  /** Present when ok=false: machine-readable reason. */
  reason?: string;
}