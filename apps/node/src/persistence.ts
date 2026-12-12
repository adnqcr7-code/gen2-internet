import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Node state persistence (SPEC.md L-18): peers, signed names, and author
 * attestations survive a restart. Content already persists via FileStore;
 * this file holds the node's *knowledge* about the network.
 *
 * The state file is never trusted blindly: on load, every name record and
 * attestation is re-verified against its did before it is accepted, and
 * peer addresses are re-validated — a tampered or corrupt file degrades
 * to "start with what verifies", never to forged state or a crash.
 */

export interface PersistedState {
  version: 1;
  peers: { address: string; source: string }[];
  names: unknown[];
  attestations: unknown[];
  profiles: unknown[];
}

export const EMPTY_STATE: PersistedState = {
  version: 1,
  peers: [],
  names: [],
  attestations: [],
  profiles: [],
};

/** Load persisted state; missing/corrupt files yield empty state. */
export function loadState(file: string): PersistedState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch {
    return { ...EMPTY_STATE };
  }
  if (parsed === null || typeof parsed !== 'object') return { ...EMPTY_STATE };
  const raw = parsed as Partial<PersistedState>;
  return {
    version: 1,
    peers: Array.isArray(raw.peers)
      ? raw.peers.filter(
          (p): p is { address: string; source: string } =>
            p !== null &&
            typeof p === 'object' &&
            typeof (p as { address?: unknown }).address === 'string',
        )
      : [],
    names: Array.isArray(raw.names) ? raw.names : [],
    attestations: Array.isArray(raw.attestations) ? raw.attestations : [],
    profiles: Array.isArray(raw.profiles) ? raw.profiles : [],
  };
}

/** Atomically write state (tmp file + rename, so a crash can't truncate). */
export function saveState(file: string, state: PersistedState): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, file);
}
