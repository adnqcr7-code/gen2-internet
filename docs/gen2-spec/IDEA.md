# GEN2 Internet — Idea

## One paragraph

GEN2 is a research-grade, decentralized, content-addressed network project
(monorepo: `gen2-internet`). It aims to be a cleaner, user-first alternative
architecture for the Internet: nodes provide transport, storage, discovery,
and application capabilities; clients stay in control of permissions; content
is referenced by cryptographic identifiers rather than server locations; and
no single company is required to operate the network.

## Principles

From the project README and architecture notes:

- **Free basic participation.** Joining and reading is not gated on payment.
- **User-controlled identity and data.** Identity proves control of a key,
  not that a person is "morally good"; applications request the minimum data
  they need, and user data is exportable and portable.
- **AI is allowed as a tool.** Automated abuse is constrained by behavior,
  provenance, rate limits, permissions, and abuse response — not by banning
  AI-generated work categorically.
- **Content provenance is transparent** rather than surveillance-based.
- **Voluntary payments are optional.** Tips, donations, gifts, and creator
  support. They are not the protocol's admission ticket.
- **No single company should be required** to operate the network.
- **Open protocols, replaceable implementations.**
- **Useful and trusted work is favored** over maximizing time-on-site; ranking
  algorithms must be replaceable and inspectable.
- **An overlay on the existing internet first.** No new physical cables, no
  private fiber: standard TCP/IP, DNS, HTTP(S), WebRTC, and CDNs are enough to
  get started.

## What is built today (baseline)

The repository is an intentionally incomplete scaffold that defines boundaries
and safe interfaces first, then fills in implementations. The current working
vertical slice is:

- **Content addressing** — `@gen2/protocol`: sha256 + base32 content IDs
  (`g2…`), length-prefixed frames, verification envelopes.
- **Storage** — `@gen2/storage`: `ContentStore` (dedupe by cid, verify on read,
  quota), `MemoryStore`, `FileStore`.
- **Security layers** — `@gen2/security`: `RateLimiter` (publishing),
  plus scaffold surfaces for quota, quarantine, anomaly detection.
- **Identity** — `@gen2/identity`: Ed25519 key pairs, `did:gen2:` DIDs,
  sign/verify, signed content.
- **Node / HTTP bridge** — `apps/node`: a dependency-free HTTP server with
  `POST /api/publish`, `GET /c/:cid` (immutable, cache-friendly),
  `GET /api/cids`, `POST /api/mirror` (pull replication), `/health`, and the
  GEN2 Browser UI served directly.
- **Browser UI** — `apps/browser`: a vanilla-TS client shell (address bar,
  publisher, viewer, explorer, peer list, identity panel).
- **Real tests** — `node --test` suite (protocol, storage, security, identity,
  bridge HTTP, browser UI, node-to-node integration).

## The problem being solved

Today's Internet centralizes attention, identity, storage, and monetization in
a handful of platforms. Data is trapped, provenance is opaque, and abuse
controls are hidden. GEN2 is a bet that a **content-addressed overlay** plus
**explicit, replaceable governance and security layers** can provide the same
useful network with different defaults: users own their data, content is
addressed by what it *is* rather than where it lives, and participation is free
by default.

## Success metrics (direction)

Usefulness, creator diversity, abuse rates, privacy, uptime, accessibility,
and user control — rather than raw engagement.

## Roadmap shape

1. **Working vertical slice (done):** publish → store → verify → fetch over
   plain HTTP via the bridge.
2. **Two-node networking (this milestone):** Node A can push or fetch content
   to/from Node B given B's address; real cross-process tests. v1 discovery is
   *manual peer addressing* — no central directory, no required bootstrap
   server (decision recorded in `SPEC.md`).
3. **Discovery & transport beyond HTTP:** DHT/gossip and WebRTC/UDP transports
   under the same content-addressed semantics (see Open Questions in
   `SPEC.md`).
4. **Economy, provenance, governance:** voluntary payments, signed provenance,
   public versioned protocol changes.

See `SPEC.md` for the normative contract: Locked decisions (must not be
silently overridden) and Open Questions (to resolve deliberately, recording the
decision).