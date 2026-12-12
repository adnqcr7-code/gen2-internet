import { parsePeerAddress, type PeerAddress } from './peer.ts';

/**
 * Gossip peer discovery (SPEC.md L-14): additive on top of manual addressing
 * (L-13). There is still no central directory and no required bootstrap
 * server — a node only ever needs ONE reachable peer, and from there nodes
 * exchange the peer addresses they know, so knowledge spreads hop by hop:
 *
 *   C knows only B, B knows A  ->  one gossip round  ->  C also knows A.
 *
 * A peer address stays a plain http(s) origin; gossip only changes *how* a
 * node learns addresses, never what an address is.
 */

export type PeerSource = 'manual' | 'seed' | 'announce' | 'gossip' | 'lan';

export interface KnownPeer {
  address: PeerAddress;
  source: PeerSource;
  firstSeen: number;
  lastSeen: number;
  /** Consecutive failed gossip contacts; reset on success. */
  failures: number;
}

export interface PeerBookOptions {
  /** This node's own address; never stored as a peer of itself. */
  self?: string;
  /** Hard cap on known peers (default 256) so gossip cannot flood memory. */
  maxPeers?: number;
  /** Clock override for tests. */
  now?: () => number;
}

const DEFAULT_MAX_PEERS = 256;
/** Max addresses accepted from a single announce/gossip message. */
export const MAX_PEERS_PER_MESSAGE = 128;

export class PeerBook {
  private readonly peers = new Map<PeerAddress, KnownPeer>();
  private readonly maxPeers: number;
  private readonly now: () => number;
  private selfAddress?: PeerAddress;

  constructor(opts: PeerBookOptions = {}) {
    this.maxPeers = Math.max(1, opts.maxPeers ?? DEFAULT_MAX_PEERS);
    this.now = opts.now ?? Date.now;
    if (opts.self !== undefined) this.setSelf(opts.self);
  }

  get self(): PeerAddress | undefined {
    return this.selfAddress;
  }

  setSelf(address: string): PeerAddress {
    this.selfAddress = parsePeerAddress(address);
    this.peers.delete(this.selfAddress);
    return this.selfAddress;
  }

  get size(): number {
    return this.peers.size;
  }

  has(address: string): boolean {
    try {
      return this.peers.has(parsePeerAddress(address));
    } catch {
      return false;
    }
  }

  /**
   * Learn one peer. Returns true only if it is newly learned.
   * Invalid addresses and our own address are ignored (false), never thrown,
   * so a hostile or buggy gossip message cannot crash discovery.
   */
  add(input: unknown, source: PeerSource = 'gossip'): boolean {
    let address: PeerAddress;
    try {
      address = parsePeerAddress(input as string);
    } catch {
      return false;
    }
    if (address === this.selfAddress) return false;
    const now = this.now();
    const existing = this.peers.get(address);
    if (existing) {
      existing.lastSeen = now;
      // A deliberate source (manual/seed) outranks hearsay.
      if (source === 'manual' || source === 'seed') existing.source = source;
      return false;
    }
    this.peers.set(address, {
      address,
      source,
      firstSeen: now,
      lastSeen: now,
      failures: 0,
    });
    this.enforceCap();
    return true;
  }

  /**
   * Learn many peers from one message. Entries may be bare address strings
   * or `{ address }` records. Returns how many were newly learned.
   */
  merge(entries: unknown, source: PeerSource = 'gossip'): number {
    if (!Array.isArray(entries)) return 0;
    let learned = 0;
    for (const entry of entries.slice(0, MAX_PEERS_PER_MESSAGE)) {
      const address =
        typeof entry === 'string'
          ? entry
          : entry !== null && typeof entry === 'object'
            ? (entry as { address?: unknown }).address
            : undefined;
      if (this.add(address, source)) learned += 1;
    }
    return learned;
  }

  /** Known peers, most recently seen first. */
  list(): KnownPeer[] {
    return [...this.peers.values()].sort((a, b) => b.lastSeen - a.lastSeen);
  }

  addresses(): PeerAddress[] {
    return this.list().map(p => p.address);
  }

  remove(address: string): boolean {
    try {
      return this.peers.delete(parsePeerAddress(address));
    } catch {
      return false;
    }
  }

  recordSuccess(address: string): void {
    const peer = this.lookup(address);
    if (peer) {
      peer.failures = 0;
      peer.lastSeen = this.now();
    }
  }

  recordFailure(address: string): void {
    const peer = this.lookup(address);
    if (peer) peer.failures += 1;
  }

  /** Drop peers not seen within maxAgeMs. Returns how many were dropped. */
  prune(maxAgeMs: number): number {
    const cutoff = this.now() - maxAgeMs;
    let dropped = 0;
    for (const [address, peer] of this.peers) {
      if (peer.lastSeen < cutoff && peer.source !== 'manual' && peer.source !== 'seed') {
        this.peers.delete(address);
        dropped += 1;
      }
    }
    return dropped;
  }

  clear(): void {
    this.peers.clear();
  }

  private lookup(address: string): KnownPeer | undefined {
    try {
      return this.peers.get(parsePeerAddress(address));
    } catch {
      return undefined;
    }
  }

  private enforceCap(): void {
    while (this.peers.size > this.maxPeers) {
      // Evict hearsay (gossip/announce) before deliberate peers, oldest first.
      const sorted = [...this.peers.values()].sort((a, b) => {
        const rank = (p: KnownPeer) =>
          p.source === 'manual' || p.source === 'seed' ? 1 : 0;
        return rank(a) - rank(b) || a.lastSeen - b.lastSeen;
      });
      const victim = sorted[0];
      if (!victim) return;
      this.peers.delete(victim.address);
    }
  }
}

export interface GossipRoundResult {
  contacted: number;
  failed: number;
  /** Peers learned this round that we did not know before. */
  learned: number;
}

type FetchFn = typeof fetch;

/**
 * One gossip round: announce ourselves (and who we know) to every known
 * peer, and merge who they know in return. Failures are recorded on the
 * peer, not thrown — one dead peer must not block discovery.
 */
export async function exchangePeers(
  book: PeerBook,
  opts: {
    fetchFn?: FetchFn;
    timeoutMs?: number;
    /** Cids this node holds, announced so peers can route/replicate. */
    provides?: string[];
    /** Called with each peer's announced cids (unvalidated strings). */
    onProvides?: (peer: PeerAddress, cids: string[]) => void;
    /** Signed name records to announce (opaque to discovery; verified by caller). */
    names?: unknown[];
    /** Called with each peer's announced name records (unverified). */
    onNames?: (peer: PeerAddress, records: unknown[]) => void;
    /** Signed attestations to announce (opaque; verified by caller). */
    attestations?: unknown[];
    profiles?: unknown[];
    onProfiles?: (peer: string, records: unknown[]) => void;
    /** Called with each peer's announced attestations (unverified). */
    onAttestations?: (peer: PeerAddress, records: unknown[]) => void;
  } = {},
): Promise<GossipRoundResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 5_000;
  const targets = book.addresses();
  let learned = 0;
  let failed = 0;

  await Promise.all(
    targets.map(async peer => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(`${peer}/api/peers/announce`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            address: book.self,
            peers: book.addresses(),
            provides: opts.provides ?? [],
            names: opts.names ?? [],
            attestations: opts.attestations ?? [],
            profiles: opts.profiles ?? [],
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`announce to ${peer} -> ${res.status}`);
        const body = (await res.json()) as {
          self?: unknown;
          peers?: unknown;
          provides?: unknown;
          names?: unknown;
          attestations?: unknown;
          profiles?: unknown;
        };
        learned += book.add(body.self, 'gossip') ? 1 : 0;
        learned += book.merge(body.peers, 'gossip');
        if (opts.onAttestations && Array.isArray(body.attestations)) {
          opts.onAttestations(peer, body.attestations);
        }
        if (opts.onNames && Array.isArray(body.names)) {
          opts.onNames(peer, body.names);
        }
        if (opts.onProvides && Array.isArray(body.provides)) {
          opts.onProvides(
            peer,
            body.provides.filter((c): c is string => typeof c === 'string'),
          );
        }
        book.recordSuccess(peer);
      } catch {
        failed += 1;
        book.recordFailure(peer);
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  return { contacted: targets.length, failed, learned };
}
