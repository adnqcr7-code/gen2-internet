import type { PeerAddress } from './peer.ts';
import type { RouteHint } from './types.ts';

/**
 * A local content-routing table: which known peers are believed to hold which
 * cids. Populated observationally from successful pushes/mirrors/fetches.
 * v1 is an in-memory optimization + provenance aid — it is *not* a global DHT.
 */
export class RoutingTable {
  /** cid -> set of peer origins that are known to hold it. */
  private readonly byCid = new Map<string, Set<PeerAddress>>();
  /** peer origin -> set of cids it is known to hold. */
  private readonly byPeer = new Map<PeerAddress, Set<string>>();

  /** Record that `peer` holds `cid`. Returns true if this was new info. */
  associate(cid: string, peer: PeerAddress): boolean {
    let cidSet = this.byCid.get(cid);
    if (!cidSet) {
      cidSet = new Set();
      this.byCid.set(cid, cidSet);
    }
    const added = !cidSet.has(peer);
    cidSet.add(peer);

    let peerSet = this.byPeer.get(peer);
    if (!peerSet) {
      peerSet = new Set();
      this.byPeer.set(peer, peerSet);
    }
    peerSet.add(cid);
    return added;
  }

  /** Peers believed to hold `cid`, in insertion order. */
  peersFor(cid: string): PeerAddress[] {
    return [...(this.byCid.get(cid) ?? [])];
  }

  /** All cids believed to be held by `peer`. */
  cidsFor(peer: PeerAddress): string[] {
    return [...(this.byPeer.get(peer) ?? [])];
  }

  has(cid: string): boolean {
    return this.byCid.has(cid);
  }

  /** Remove `peer` from the entry for `cid`. Returns true if anything changed. */
  forget(cid: string, peer: PeerAddress): boolean {
    const cidSet = this.byCid.get(cid);
    const removed = cidSet?.delete(peer) ?? false;
    if (cidSet?.size === 0) this.byCid.delete(cid);
    const peerSet = this.byPeer.get(peer);
    if (peerSet) {
      if (peerSet.delete(cid) && peerSet.size === 0) {
        this.byPeer.delete(peer);
      }
    }
    return removed;
  }

  /** All cid→peers hints. */
  routes(): RouteHint[] {
    const out: RouteHint[] = [];
    for (const [cid, peers] of this.byCid) {
      out.push({ cid, peers: [...peers] });
    }
    return out;
  }

  get size(): number {
    return this.byCid.size;
  }

  clear(): void {
    this.byCid.clear();
    this.byPeer.clear();
  }
}