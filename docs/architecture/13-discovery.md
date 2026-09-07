# Discovery

Discovery maps names or identifiers to reachable nodes without making a single directory authoritative.

## v1: manual peer addressing (SPEC.md L-13)

Peer discovery for the current two-node milestone is **manual peer addressing**:
a node learns another node's `http(s)` address directly (config/`GEN2_PEERS`,
or at runtime via the SDK). There is no central directory, no mandatory
bootstrap server, and no global DHT/gossip in v1. Content exchange is explicitly
addressed: `NodeA` is given `NodeB`'s URL out-of-band, then pushes (publishes to
B) or fetches (reads B's `/c/:cid`, or mirrors from B).

Homes: `@gen2/discovery` (`PeerAddress`, `PeerRegistry`, `PeerResolver`,
`RoutingTable`) and `@gen2/sdk` (`NodeClient`). See
[`docs/gen2-spec/SPEC.md`](../gen2-spec/SPEC.md) for the locked decision and its
consequences (e.g. browser builds must route through a reachable HTTP(S)
proxy/bridge).

Future layers (DHT/gossip/bootstrap) must remain additive behind this surface.