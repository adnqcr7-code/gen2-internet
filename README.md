# GEN2 Internet

A research-grade monorepo for a cleaner, user-first Internet architecture.

## Principles

- Free basic participation.
- User-controlled identity and data.
- AI is allowed as a tool, but automated abuse is constrained by behavior.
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
attestations with AI disclosure, verified against the author's key). Still
intentionally incomplete: most other subsystems are placeholders.

## Start

```bash
npm install
npm run build
npm test
```
