export { NodeClient } from './node-client.ts';
export type {
  PublishResult,
  MirrorResult,
  CidsResult,
} from './node-client.ts';
export {
  parsePeerAddress,
  isPeerAddress,
  PeerRegistry,
  PeerResolver,
  RoutingTable,
  type PeerAddress,
  type PeerRecord,
  type RouteHint,
} from '@gen2/discovery';