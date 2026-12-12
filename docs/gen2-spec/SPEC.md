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

### L-15. Auto-replication: every cid lives on at least N nodes

**Decision:** content must survive its original node going offline. Gossip
announces carry `provides` (cids held, capped and validated), so nodes learn
who holds what without a central index. Placement is deterministic — peers
ranked by `sha256(cid + address)` — so all nodes agree on the desired
holders with no coordinator, and different cids spread across different
peers. Each node pushes cids it holds toward the replication factor
(default 3, `GEN2_REPLICATION_FACTOR`) and pulls cids it should hold but
doesn't; bytes are always verified against the cid before acceptance.
`GET /api/replication` exposes holders vs desired holders. Replication is
best-effort background maintenance on the gossip interval, plus an immediate
round on publish; an offline peer means the next-ranked peer is tried.

### L-16. Signed names: mutable pointers owned by a key

**Decision:** a name is a signed record `{ name, did, cid, seq, updatedAt,
signature }` where the signature (Ed25519, over a canonical
`gen2-name-v1` encoding) verifies against the did itself. The address is
`<did>/<name>` — names are scoped to their owner, so there is no global
registry, no registrar, and no squatting; two people can both have a
"blog". Sequence numbers only move forward: a lower seq is a replay and is
rejected, the same seq with a different cid is a conflict. Records spread
through gossip announces (capped, each verified before storage) and are
served at `GET /api/names/:did/:name` (resolve) and `GET /n/:did/:name`
(fetch the pointed-at content). Only the key owner can move their name;
losing the key means losing the name (recovery is OQ-13).

### L-17. Signed publishing: provenance attestations, not gates

**Decision:** an author attestation is a signed claim `{ cid, did,
kind: "author", aiAssisted, derivedFrom?, note?, createdAt, signature }`
verified against the did itself, stored separately from the content so the
cid stays the hash of the raw bytes. AI assistance is disclosed in the
claim (L-7), derivation from a parent cid can be declared, and claims
spread through gossip (capped, verified before storage) via
`POST /api/attestations` / `GET /api/attestations/:cid`. One claim per
(cid, did); a newer claim replaces the author's older one. Unsigned
content remains first-class — provenance is transparent information for
readers and ranking, never a publishing gate (L-9). A claim proves the
key holder *claimed* authorship; it cannot prove they created it first.

### L-18. Node state persists across restarts, re-verified on load

**Decision:** peers, signed name records, and author attestations are
saved to a state file (`GEN2_STATE_FILE`, default `<store>/state.json`)
with atomic tmp+rename writes, debounced after changes and flushed on
shutdown. On boot the file is re-verified entry by entry — names and
attestations must pass signature verification, peer addresses must parse —
so a tampered or corrupt state file degrades to starting with whatever
verifies, never to forged state or a crash. Routing hints are not
persisted; they rebuild from gossip `provides`.

### L-19. Search over signed metadata, transparent ranking

**Decision:** attestations may carry a signed `title` and `tags`
(`gen2-attest-v2` domain; v1 records without metadata keep verifying).
Only verified attestations are indexed, so search metadata cannot be
spoofed onto someone else's content. `GET /api/search?q=` searches the
local index (learned via gossip), matches signed names too, and federates
to known peers (`local=1` stops recursion), deduping by (cid, did).
Ranking is transparent and replaceable — exact tag > title word >
substring, newest first on ties — with no engagement signals. This is
provenance-based discovery instead of an algorithmic feed.

### L-20. Human-first: AI is not a GEN2 feature

**Decision (Adnan, 2026-12-10):** GEN2 has way less AI. No AI features
in the core or the UI — no generation, no assistant, no AI ranking or
recommendation, no AI badges or prompts. The `aiAssisted` field stays in
the attestation format only as optional signed disclosure metadata for
authors who choose to declare it via the SDK; the product never promotes,
requires, or displays it. Discovery stays human: names, tags, search,
and people you follow.

### L-21. Offline LAN discovery: no internet, no seed, no hosting

**Decision:** nodes on the same local network find each other by UDP
broadcast hello (port 4546, every 5s, `GEN2_LAN=0` disables; seed
servers disable it). A hello carries only a random per-boot id and the
node's HTTP port; listeners build the peer address from the packet's
source IP, so a hello can only point back at its sender. Discovered
peers join the PeerBook as source `lan`; gossip, replication, names
and search then work exactly as online. Hosting/seed is only for
strangers' first introduction across the world — a house, school or
neighborhood GEN2 needs neither.

### L-22. Websites: signed manifest at a signed name

**Decision:** a website is a manifest content object
(`{gen2site:1, index, files:{path:{cid,type,size}}}`, max 500 files)
and the owner's signed name points at it. Any node serves it at
`/s/<did>/<name>/<path>`, pulling + hash-verifying manifest and files
from holders on demand, with a sandboxed CSP so a site cannot reach
the node API. Updating = new manifest + next seq; old versions stay
addressable by cid forever. Publish via SDK `publishSite()` or the
UI folder picker. No registrar, no hosting account, no server owns
the page.

### L-23. Free forever: no ads, no tracking, no data selling

**Decision (Adnan, 2026-12-11):** GEN2 exists to affect the internet
in a good way. Users and site owners are free: using GEN2 is always
free, and the protocol/core has **no ads, no tracking, no data
selling, no engagement algorithms**. Nobody pays with attention or
personal data. A video platform (a YouTube-like service) can adapt to
GEN2 — channels as signed names, videos as content, viewers watching
free with no tracking or ads — and creators earn only through
voluntary support (L-4), never forced ads. Any future feature that
needs ads, tracking or data selling to work does not belong in GEN2.

### L-24. Grow, don't scroll: built for the next generation

**Decision (Adnan, 2026-12-11):** GEN2 is for his little brothers'
generation — keep the internet's good parts, remove the brainwashing.
Design rules that follow:
- **You choose who you see.** Following people, chronological feed.
  No algorithm picks for you, ever (with L-20/L-23).
- **No addiction mechanics.** No infinite scroll, no autoplay-next,
  no streaks/likes-count pressure in the core UI. Feeds end.
- **Show the source.** Every post carries its signed author and
  origin; reposts keep the original attached. Think before you share.
- **Create > consume.** Publishing a site/post is as easy as reading
  one; the home screen pushes making things, not just watching.
- **Real life wins.** Offline/LAN and local community first; the
  network should send kids outside with each other, not keep them in.

### L-25. Following is private, local, and chronological

**Decision:** follows live only on the user's device (browser local
storage) and are never sent to any node — nobody can see who you
follow, so there is nothing to track or sell. Home feed has
Following / Latest tabs, strictly chronological, finite: it ends
with "You're caught up" instead of scrolling forever (L-24).

### L-26. G2TP: GEN2's own transport protocol

**Decision:** nodes talk GEN2-to-GEN2 over **G2TP v1** (UDP 4547,
`GEN2_UDP=0` disables), not HTTP. Packet: magic/version/type/msgId/
chunk index+count, 1100-byte chunks, reassembly in any order,
request retries so packet loss doesn't matter. Messages: ping/pong,
get→data/notfound, put→stored (cid verified before storing; a lying
peer cannot poison content). HTTP remains only as a compatibility
door for normal browsers and as fallback fetch. Roadmap Stage 2.

### L-27. DHT addressing: your key is your address

**Decision:** Kademlia-style DHT (roadmap Stage 3). Node id =
sha256(did); content key = sha256(cid); XOR distance, k=8, alpha=3
iterative lookup. The k closest nodes to a key store provider
records (who holds this cid, capped, expiring by churn). Nodes
bootstrap from any one peer, announce held cids after gossip, and
fall back to DHT provider lookup when gossip doesn't know a holder.
DHT RPC rides G2TP (L-26). No seed/directory required once joined.

### L-28. Video channels: chunked, free, no autoplay-next

**Decision:** a video is a manifest (`gen2video:1`) of 256 KiB chunk
cids; chunks replicate like any content. Any node streams
`/stream/<manifestCid>` with Range support, assembling only touched
chunks, each hash-verified. Channel = the creator (person page /
signed name); videos are signed posts tagged `video`. Watching is
free with no ads/tracking (L-23) and nothing autoplays next (L-24).
Roadmap Stage 4.

### L-29. Comments: signed replies, chronological, no ranking

**Decision:** a comment is signed content whose attestation carries
`derivedFrom = parent cid` (inside the signature). Replies gossip
like any attestation, thread under posts/videos via
`GET /api/replies/:cid`, stay out of the main feed (feed shows a
comment count), and display oldest-first. No like counts, no
ranking, no algorithm (L-24). Moderation is local choice: your node,
your follows.

### L-30. One-command join

**Decision:** `curl …/install.sh | sh` installs GEN2 to `~/.gen2`,
adds a `gen2` command, starts the node and opens the browser. The
public seed address bakes into the installer (`GEN2_SEED`) when the
seed launches; until then nodes find each other by LAN discovery or
manual peer address. Joining must never need an account.

### L-31. Accounts: username + password, no company

**Decision:** people get accounts, not raw keys. Username + password
derive the account key on-device (PBKDF2 600k rounds, salted by
username) — same credentials on any device = same account, nothing
stored by any server, nobody can reset or ban it. A signed profile
record carries the username so people see humans, not did codes;
usernames are claims, not globally unique (no registrar). Weak
passwords can be guessed — the UI says use a strong one. Direction
(2026-12-11): GEN2 is the internet ready to use, not a YouTube clone;
core readiness beats platform features.

### L-32. Relay for home users

**Decision:** home routers block incoming connections, so a home
node's address is `<relay>/relay/<id>`. The home node polls the relay
(outgoing only), executes queued requests locally, posts responses
back. Any public node (the seed first) can relay; the relay is a
mailbox, not an owner — content stays hash-verified end to end.
Gossip, fetch, sites and names all work through the relay address
unchanged. `GEN2_RELAY=<seed>`; the installer sets it from the seed.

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

Partially resolved: content names are `<did>/<name>` signed pointers (L-16).
Still open: peer multi-addresses (`host:port:key`, transport hints, TLS
trust pinning) and human-memorable aliases for dids.

### OQ-13. Key loss and name recovery

A signed name dies with its key. Decide whether recovery (social recovery,
pre-signed rotation records, expiry + reclaim) exists, and how it avoids
becoming a central authority.

### OQ-9. Quota, retention, and garbage collection policy

Partially resolved: replication semantics are locked as **L-15** (factor,
deterministic placement, provides announcements). Still open: eviction/GC
when a node's quota fills, and whether unpopular content may drop below the
factor.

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

- **2026-12-10:** offline LAN mode (L-21): UDP broadcast discovery,
  on by default for home nodes, off on the seed. Note: this dev sandbox
  blocks UDP sends, so the two-node LAN test skips there; it needs a
  real LAN to verify end to end.

- **2026-12-10:** search (L-19): signed title/tags on attestations,
  `GET /api/search` with peer federation, SDK `search()`; verified live
  (published on A, found by tag from B) and in tests.

- **2026-12-10:** persistence (L-18): peers/names/attestations saved to
  `state.json` (atomic writes), re-verified on load, restored counts
  logged at boot; verified live across a real restart and against a
  tampered state file in tests.

- **2026-12-10:** signed publishing (L-17): attestations in
  `@gen2/provenance`, `POST /api/attestations`,
  `GET /api/attestations/:cid`, gossip propagation, SDK
  `publishSigned()/attestations()`; forged claims rejected, AI disclosure
  is inside the signature, verified in tests and a live two-node demo.

- **2026-12-10:** signed names (L-16): name records + `NameStore` in
  `@gen2/identity`, `POST /api/names`, `GET /api/names/:did/:name`,
  `GET /n/:did/:name`, gossip propagation, SDK
  `signAndPublishName()/resolveName()`; forged and replayed records are
  rejected, verified in tests and a live two-node demo.

- **2026-12-10:** auto-replication (L-15): `provides` in gossip announces,
  deterministic placement in `@gen2/storage`, push/pull replication rounds
  on the bridge, `GET /api/replication`, SDK `replication()`,
  `GEN2_REPLICATION_FACTOR`; verified live — content published on node A
  was fetched from C after A was killed.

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