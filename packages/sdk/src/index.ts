export { NodeClient } from './node-client.ts';
export type {
  PublishResult,
  MirrorResult,
  CidsResult,
  KnownPeer,
  PeersResult,
  FindResult,
} from './node-client.ts';
export {
  parsePeerAddress,
  isPeerAddress,
  PeerRegistry,
  PeerResolver,
  RoutingTable,
  PeerBook,
  exchangePeers,
  type PeerAddress,
  type PeerRecord,
  type RouteHint,
} from '@gen2/discovery';