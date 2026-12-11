# GEN2 Internet — Protocol Specification

Status: **early prototype**. This document is the normative contract for what
must not be silently overridden (Locked) and what still needs a deliberate,
documented decision (Open Questions).

- Companion idea doc: [`IDEA.md`](./IDEA.md)
- Architecture background: [`docs/architecture/`](../architecture/)

---

## Conventions used in this document

- **Locked** — a decision that is committed. Implementations, including future
  browser/discovery/security work, must not silently contradict it. To change
  a Locked decision, propose the change openly in this document and record the
  reasoning; do not just re-implement.
- **Open Question** — unresolved by design. Each must be resolved deliberately
  and the decision recorded here (not just implemented silently).

---

## Locked design decisions

### L-1. Overlay on the existing internet first

GEN2 migrates as a **software overlay network on the existing internet**. No
new physical infrastructure is required: standard TCP/IP, DNS, HTTP(S),
WebRTC, and CDNs are sufficient. The current transport is plain HTTP(S);
future native transports must not require physical-network changes either.

Rationale: a new network is not useful if only new-network clients can reach
it. Interoperability with ordinary web infrastructure and unrestricted
entry for any operator is a first-class requirement
(`docs/architecture/19-migration.md`, `21-bridge.md`).

### L-2. Content identity is a cryptographic hash of the bytes

Content is addressed by what it *is*, not where it lives. Two nodes storing
the same bytes produce the same content ID (`g2…`, sha256 → base32). There
are **no UUIDs, no registry, no server-assigned locations**, and no ownership
of a name. The bridge never invents locations; `GET /c/:cid` returns exactly
the bytes that hash to `cid`.

This is what makes the network globally consistent without any central
authority (`docs/architecture/12-storage.md`, `21-bridge.md`).

### L-3. Integrity is verified on read (and mirror)

Reads recompute the content hash and compare against the requested cid.
Mismatches surface as errors, never as silent corruption. Mirroring
(replication) accepts content only after verification against the cid.

### L-4. Free basic participation; payments are voluntary

Basic participation and reading require no payment. Payments are optional
transfers (tips, donations, gifts, creator support) and are **not** the
protocol's admission ticket (`docs/architecture/06-free-network.md`,
`07-economy.md`).

### L-5. Identity proves key control, not moral goodness

Identity (Ed25519 key pair → `did:gen2:` DID) proves control of a key.
Reputation and abuse controls are separate layers, and must not leak into the
identity primitive (`docs/architecture/03-trust-model.md`).

### L-6. User data is owned and portable

Applications request the minimum data they need. User data is exportable and
portable. Clients remain in control of permissions
(`docs/architecture/02-system-model.md`, `04-data-ownership.md`).

### L-7. AI-generated content is not automatically malicious

GEN2 constrains abuse through **behavior, provenance, rate limits,
permissions, and abuse response** — not by categorical bans on AI-generated
work, and not by distrusting content based on origin. Content is verified by
hash only (`docs/architecture/05-ai-policy.md`, `21-bridge.md`).

### L-8. Security is layered

Authentication, authorization, rate limits, quotas, anomaly detection,
quarantine, and recovery compose into layers — no single choke point
(`docs/architecture/14-security.md`). Publishing is rate-limited and payload
size is capped; storage enforces quotas.

### L-9. Provenance is transparent, not surveillance-based

Content can be Ed25519-signed so authorship is verifiable outside any bridge;
this is explicit provenance, not covert profiling
(`docs/architecture/16-privacy.md`).

### L-10. Privacy: minimize collection; separate public identity from private metadata

Avoid turning security logs into permanent user profiles. Rate-limiting uses
best-effort caller keys (e.g. `X-Forwarded-For` / socket address), not
surveillance identities (`docs/architecture/16-privacy.md`).

### L-11. Interoperability first via the HTTP bridge; native transports must stay substitutable

The **Bridge** (`apps/node/src/bridge.ts`) is GEN2's interoperable door:
`POST /api/publish`, `GET /c/:cid`, `GET /api/cids`, `POST /api/mirror`,
`/health`. When a native peer protocol arrives it must remain (a) exactly as
correct for content-addressed semantics and (b) substitutable — nothing may
depend on HTTP-only behavior the peer protocol cannot also provide
(`docs/architecture/21-bridge.md`).

### L-12. Replication (v1) is pull-based and content-addressable

Any node can `POST /api/mirror` with `{ origin, cid }` to fetch and verify a
cid from another bridge and store it locally. No central index is required for a
successful content exchange between two explicit peers.

### L-13. Discovery v1: manual peer addressing (no central directory)

**Decision (recorded from Open Question OQ-1):** Peer discovery for the
initial two-node system is **manual peer addressing**: to talk to another
node, one node is given the other's address directly (as an `http(s)` URL, via
configuration/environment like `GEN2_PEERS`, or at runtime through the SDK).
There is **no central directory, no mandatory bootstrap server, and no global
DHT/gossip in v1.**

Why:

- It best satisfies **L-1** (overlay on the existing internet): any two hosts
  reachable over TCP/IP can exchange content today with zero new
  infrastructure.
- It preserves the no-single-company principle: nobody must run a directory
  for content to flow between two peers.
- It is a strict lower bound of what any richer discovery must provide —
  future DHT/gossip/bootstrap augment *how* a node learns peer addresses; they
  do not change *that* a peer address is a plain reachable origin.

Consequences other subsystems must respect:

- A node may know **zero, one, or many** peer addresses; presence of a peer in
  the registry is about that node's configuration, not about the whole
  network.
- Content exchange is **explicitly addressed**: `NodeA` gains `NodeB`'s URL
  out-of-band, then pushes (publishes to B) or fetches (reads B's `/c/:cid` /
  mirrors from B).
- Discovery code must keep the manual-addressing path working forever; DHT /
  gossip are additive layers behind the same `PeerRegistry`/resolver surface.
- Browser builds cannot assume privileged UDP/raw sockets; they must route
  peer addresses through a reachable HTTP(S) proxy/bridge (see OQ-7).

Interface homes: `@gen2/discovery` (`PeerAddress`, `PeerRegistry`,
`PeerResolver`, `RoutingTable`) and `@gen2/sdk` (`NodeClient`) — see
`packages/discovery`, `packages/sdk`.

### L-14. Discovery v2: gossip peer exchange (additive, still no directory)

**Decision (recorded from Open Question OQ-6, gossip candidate):** nodes
exchange known peer addresses directly. `POST /api/peers/announce` carries
`{ address, peers }`; the receiver learns the announcer and who they know,
and replies with who it knows. `GET /api/peers` lists known peers,
`POST /api/peers` is the manual L-13 add, and `GET /api/find/:cid` reports
which known peers hold a cid. A node needs only **one** reachable seed peer;
knowledge then spreads hop by hop (C knows B, B knows A, one gossip round
and C knows A). There is still no central directory, no required bootstrap
server, and no governing organization.

Safety rails: peer lists are capped per message and per node, invalid
addresses are ignored rather than stored, a node never stores itself, and
announces are rate-limited. Manual addressing (L-13) keeps working forever;
a DHT may still be added later behind the same `PeerBook` surface.
A public node must advertise its reachable origin (`GEN2_SELF_URL`);
the loopback default is for local use only.

---

## Resolved Open Questions

### OQ-1. Discovery without a central directory

- **Question:** how do nodes find each other when the network explicitly
  forbids a single authoritative directory?
- **Resolution:** manual peer addressing for v1 — **locked as L-13** above.
  One node is given another node's reachable address directly; pull-based
  mirror does the rest. DHT/gossip/bootstrap are future layers, recorded as
  OQ-6/OQ-7 below.

### OQ-2. Node-to-node transport for the first real two-process test

- **Question:** what wire protocol carries content between two independent
  node processes for this milestone?
- **Resolution:** plain HTTP(S) reusing the locked Bridge routes. A client
  (an SDK `NodeClient`) pushes via `POST /api/publish` on the target and pulls
  via `GET /c/:cid` or `POST /api/mirror`. Proven by real cross-process tests
  (`tests/integration/process-to-process.test.ts`).

---

## Open Questions (unresolved)

### OQ-6. Global peer discovery (DHT / gossip / rendezvous)

Partially resolved: gossip peer exchange is locked as **L-14**. Still open:
whether a Kademlia-style DHT (`packages/discovery/src/dht.ts`) or opt-in
rendezvous relays are needed at larger scale, and how peer-list poisoning
(Sybil addresses) is damped beyond caps + rate limits. Constraint stands:
additive behind manual addressing (L-13), no governing organization.

### OQ-7. Browser-native transport

Browsers cannot open raw TCP/UDP sockets, so a browser client needs a bridge /
service worker bridging WebRTC or WebSocket to reach peers. Decide the
browser ↔ node transport contract (see `docs/architecture/10-browser.md`).
Until decided, browsers use the HTTP bridge.

### OQ-8. Address formats beyond raw URLs

Manual addressing is currently a bare `http(s)` origin. Decide whether to add
a structured multi-address (`host:port:key`, transport hints, TLS trust
pinning) and how names map to addresses.

### OQ-9. Quota, retention, and garbage collection policy

Storage enforces quotas; retention (who keeps which content, when it may be
evicted) is not yet designed. Replication semantics depend on this.

### OQ-10. Voluntary economy details

Tips/donations: currency, receipt verification, double-spend of goodwill,
webhooks. Payments are optional (L-4) but the mechanics are open.

### OQ-11. Reputation without surveillance

How to dampen abuse using behavior signals without creating permanent user
profiles (see L-9, L-10). Signals exist scaffolded (`abuse-score`,
`anomaly`); their combination policy is open.

### OQ-12. Governance and versioning mechanics

L-8/L-11 imply public versioned protocol changes; the concrete mechanism
(proposals, transitions, feature negotiation in handshake) is open
(`docs/architecture/17-governance.md`).

---

## Changelog

- **2026-12-10:** gossip peer discovery (L-14): `PeerBook` + peer exchange
  in `@gen2/discovery`, `/api/peers`, `/api/peers/announce`, `/api/find/:cid`
  on the bridge, SDK `peers()/announce()/addPeer()/find()`, periodic gossip
  in the node entry point (`GEN2_GOSSIP_MS`, `GEN2_SELF_URL`), and a
  three-node chain test proving C learns A through B alone.

- **2026-09 (this milestone):** authored `IDEA.md`/`SPEC.md`; resolved OQ-1
  (discovery) and OQ-2 (transport) and locked them as L-13/OQ-2 resolution;
  implemented `@gen2/discovery` manual peer addressing + `@gen2/sdk`
  `NodeClient`; fixed boot-time `GEN2_PEERS` seeding to pull peers' content
  into the node's own store; added cross-process integration tests.