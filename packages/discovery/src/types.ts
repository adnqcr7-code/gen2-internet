import type { PeerAddress } from './peer.ts';

/** A named peer entry in a local registry. `name` is local only — not global. */
export interface PeerRecord {
  name: string;
  address: PeerAddress;
}

/**
 * A local routing hint: cids (or cid prefixes) this peer is known to hold.
 * v1 uses a simple bidirectional index; richer routing keys can come later.
 */
export interface RouteHint {
  cid: string;
  peers: PeerAddress[];
}