# Bridge Architecture

The **Bridge** is GEN2's interoperable door to the current internet. It
implements the locked migration path—*an overlay network on the existing
internet first*—so GEN2 can reach the world without new physical
infrastructure (no new cables, no private fiber: standard TCP/IP, DNS,
HTTP(S), and CDNs are enough).

## Why a bridge

A new network is not useful if only new-network clients can reach it. The
bridge lets *any* ordinary HTTP client (browsers, scripts, mobile apps,
existing websites) publish and fetch GEN2 content today, while the GEN2
protocol and node stack grow underneath.

Because GEN2 content is **content-addressed** (identity = hash of bytes),
the bridge never invents locations. `GET /c/:cid` serves exactly the bytes
that hash to `cid`, so what the bridge serves is what the whole network
agrees on—no server-assigned address, no single point of truth.

## Subsystem: `apps/node/src/bridge.ts`

A dependency-free implementation on Node's built-in `http`:

| Route | Method | Purpose |
|-------|--------|---------|
| `/api/publish` | POST | Read body (≤ max), store content-addressed bytes; return `{ cid, url }` |
| `/c/:cid` | GET | Fetch and integrity-check bytes by content id; cache immutably |
| `/api/cids` | GET | List stored content ids + size (peer discovery aid) |
| `/api/mirror` | POST | Pull-verify `{ origin, cid }` from a peer bridge into local store |
| `/health` | GET | Liveness for load balancers and probes |

## Behavior contract

- **Identity is derived**: two nodes storing the same bytes produce the
  same `cid`. No UUIDs, no registry, no ownership.
- **Integrity on read**: `getVerified` recomputes the hash of returned
  bytes; mismatches surface as errors instead of silent corruption.
- **Durable by default**: `npm run dev` writes to `.gen2-store/` via
  `FileStore`; `npm run demo` uses in-memory storage.
- **Replication is pull-based**: any node can `POST /api/mirror` to
  fetch+verify a cid from another bridge. No central index needed.
- **Provenance-ready**: content can be Ed25519-signed; a `did:gen2:`
  identity + signature verify authorship outside the bridge.
- **Abuse-resistant publishing**: each caller key (from
  `X-Forwarded-For`/`X-GEN2-ID`/remote socket) is rate-limited; payload
  size is capped.
- **Cache-friendly reads**: responses set
  `Cache-Control: public, max-age=31536000, immutable` + `ETag`—every
  CDN edge can cache forever because content addresses guarantee
  immutability.
- **No cross-origin assumptions**: plain JSON + octet-stream responses,
  `X-Content-Type-Options: nosniff`.

## Security model

The bridge follows the layered-defense position in
`docs/architecture/14-security.md`. Rate limiting is the first real layer
for publishing; the storage slice enforces quota; identity/provenance
subsystems (not yet implemented) will add author reputation later.
Deliberately, content on the bridge is *not* treated as malicious based
on origin—it is verified by hash only, consistent with the locked AI-policy
decision.

## Deployment shape (no new cable)

1. Run `apps/node` (Node 22+/24+) behind TLS (e.g. Caddy/nginx terminal).
2. Point a DNS name at it.
3. Put any CDN in front; immutable cache headers do the rest.
4. Multiple bridge operators = independent entry points to the same
   content-addressed namespace.

## Reopening a decision

The HTTP overlay was chosen as the *first* interop path. When GEN2 gets a
native peer protocol, the Bridge must remain (a) exactly as correct for
content-addressed semantics and (b) substitutable—nothing should depend on
HTTP-only behavior that the peer protocol cannot also provide.