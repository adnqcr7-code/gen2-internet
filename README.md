# GEN2 Internet

A research-grade monorepo for a cleaner, user-first Internet architecture.

## Principles

- Free forever: no ads, no tracking, no data selling. Users and site
  owners are free; nobody pays with attention or personal data.
- User-controlled identity and data.
- Human-first: no AI features, no AI ranking, no generated feed. AI is not
  part of the product; at most, an author may disclose it in signed metadata.
- Content provenance is transparent rather than surveillance-based.
- Voluntary payments are optional.
- No single company should be required to operate the network.
- Open protocols and replaceable implementations.

## Status

Early prototype architecture. Working today: content addressing, storage,
identity, an HTTP node + browser UI, manual peer addressing, and gossip peer
discovery (nodes exchange peer lists — no central directory), and
auto-replication (every cid kept on 3 nodes, so content survives a node
going offline), and signed names (`<did>/blog` mutable pointers only the
key owner can move — no registrar), and signed publishing (author
attestations verified against the author's key), and
persistence (peers, names and claims survive restarts, re-verified on load),
search over signed titles/tags with transparent ranking, and offline LAN discovery (nearby nodes find each other with no internet
at all), and websites (signed manifest served at `/s/<did>/<name>/`). Still
intentionally incomplete: most other subsystems are placeholders.

## Start

```bash
npm install
npm run build
npm test
```
