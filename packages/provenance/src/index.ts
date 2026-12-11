export {
  createAttestation,
  verifyAttestation,
  canonicalAttestationBytes,
  AttestationStore,
  MAX_ATTESTATIONS_PER_MESSAGE,
  type Attestation,
  type AttestationVerifyResult,
  type AttestationAcceptResult,
} from './attestation.ts';
export {
  scoreAttestation,
  searchAttestations,
  type SearchHit,
} from './search.ts';
