export {
  parsePeerAddress,
  isPeerAddress,
  type PeerAddress,
} from './peer.ts';
export { PeerRegistry } from './peer-table.ts';
export { PeerResolver } from './resolver.ts';
export { RoutingTable } from './routing-table.ts';
export type { PeerRecord, RouteHint } from './types.ts';export {
  PeerBook,
  exchangePeers,
  MAX_PEERS_PER_MESSAGE,
  type KnownPeer,
  type PeerSource,
  type PeerBookOptions,
  type GossipRoundResult,
} from './gossip.ts';
export {
  LanDiscovery,
  parseLanHello,
  lanAddress,
  LAN_DISCOVERY_PORT,
  type LanHello,
  type LanDiscoveryOptions,
} from './lan.ts';
export {
  DhtNode,
  dhtId,
  xorDistance,
  DHT_K,
  DHT_ALPHA,
  type DhtContact,
  type DhtRpc,
} from './dht.ts';
export { RelayHub, isRelayId, type RelayRequest, type RelayResponse } from './relay.ts';
