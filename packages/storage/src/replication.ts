import { isContentId, sha256Hex } from '@gen2/protocol';

/**
 * Auto-replication placement (SPEC.md L-15): every cid should live on at
 * least `factor` nodes, so content survives its original node going offline.
 *
 * Placement is deterministic — peers are ranked by sha256(cid + address) —
 * so every node independently agrees on who *should* hold a cid without any
 * coordinator, and different cids spread across different peers instead of
 * piling onto the same ones.
 */

export const DEFAULT_REPLICATION_FACTOR = 3;
/** Max cids a node announces as provided in one gossip message. */
export const MAX_PROVIDES_PER_MESSAGE = 512;

const encoder = new TextEncoder();

/** Rank peer addresses for a cid, most-preferred holder first. */
export function rankPeers(cid: string, addresses: string[]): string[] {
  const unique = [...new Set(addresses)];
  return unique
    .map(address => ({
      address,
      score: sha256Hex(encoder.encode(`${cid}\n${address}`)),
    }))
    .sort((a, b) => (a.score < b.score ? -1 : a.score > b.score ? 1 : 0))
    .map(entry => entry.address);
}

/**
 * The `factor` peers that should hold `cid`, chosen deterministically from
 * `addresses` (which should include the local node). Fewer than `factor`
 * are returned when the network is smaller than the factor.
 */
export function desiredHolders(
  cid: string,
  addresses: string[],
  factor: number = DEFAULT_REPLICATION_FACTOR,
): string[] {
  if (factor <= 0) return [];
  return rankPeers(cid, addresses).slice(0, factor);
}

/**
 * Sanitize a `provides` list from a gossip message: valid cids only,
 * deduped, capped. Junk is dropped, never thrown.
 */
export function validProvides(entries: unknown): string[] {
  if (!Array.isArray(entries)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (typeof entry !== 'string' || !isContentId(entry) || seen.has(entry)) {
      continue;
    }
    seen.add(entry);
    out.push(entry);
    if (out.length >= MAX_PROVIDES_PER_MESSAGE) break;
  }
  return out;
}
