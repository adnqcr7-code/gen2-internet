# Quick‑Start for GEN2 Internet

Spins up a **local GEN2 Bridge node** with a real **Browser UI**, publishes
a document, and fetches it back—content addressed, over plain HTTP. This is
the real, working vertical slice (protocol → storage → security → bridge → browser).

## Prerequisites

- Node.js ≥ 22 (Node 24 recommended for native TS runs)
- npm (bundled)

## Bootstrap

```bash
npm install
```

## Build

```bash
npm run build
```

Compiles all packages/apps with TypeScript project references (`tsc -b`)
into `dist/` output that package `main` entries point at.

## Run the bridge + publish a demo

```bash
npm run dev
```

This starts a persistent GEN2 node (HTTP + content-addressed) on
`http://127.0.0.1:4545`. Published content is stored on disk under
`.gen2-store/` and survives restarts. Output:

```
GEN2 node listening on http://127.0.0.1:4545
Store dir    : ./gen2-store
```

For a throwaway demo that exits on Ctrl+C, use `npm run demo` instead.

## Open the Browser UI

With the node running, open:

```
http://127.0.0.1:4545/
```

The GEN2 Browser loads directly from the node — no separate dev server.
From the UI you can paste a `g2…` address, publish with a live CID preview
(and optional `did:gen2:` signature), browse everything on the node, manage
local identities, and mirror content from peer nodes.

## Use the API

```bash
# health
curl http://127.0.0.1:4545/health

# publish bytes -> { cid, url, size }
curl -X POST http://127.0.0.1:4545/api/publish -d '{"hello":"gen2"}'

# fetch by content address (any client, forever cacheable)
curl http://127.0.0.1:4545/c/<cid>

# list stored content
curl http://127.0.0.1:4545/api/cids
```

Open the `/c/<cid>` URL in a browser to fetch the bytes back. Same content
→ same `cid`, anywhere, on any operator's bridge.

## Multi-node (mirroring)

Point one node at a peer to replicate its content on boot:

```bash
$env:GEN2_PEERS="http://127.0.0.1:4544"; npm run dev
```

Or mirror on demand: `POST /api/mirror` with `{ "origin": "<peer>", "cid": "<cid>" }`.
A second node can then serve the mirrored bytes under the same content address.

## Two-node networking via the SDK

Peer discovery v1 is **manual peer addressing** (see SPEC.md L-13): one node is
given the other's address directly. From any Node script:

```ts
import { NodeClient } from '@gen2/sdk';

const a = new NodeClient('http://127.0.0.1:4545'); // node A
const b = new NodeClient('http://127.0.0.1:4546'); // node B

const { cid } = await b.pushText('hello from A to B'); // push: publish onto B
const bytes = await a.fetch(cid);                      // fetch: read B's /c/:cid
await a.mirror(b.address.origin, cid);                 // pull B's content into A
```

Networking is proven end-to-end by real cross-process tests
(`tests/integration/process-to-process.test.ts`: two independent `node`
processes exchange content over HTTP with no central directory).

## Test

```bash
npm test
```

Runs the build, then executes the real test suite with `node --test`
(protocol, storage, security, identity, bridge HTTP + browser-UI
integration, discovery, SDK networking — 116 tests). All tests must pass
green; the runner exits non-zero on failure.

## Lint

```bash
npm run lint
```

Checks scaffold invariants (packages declare `main`/`types`, no leftover
placeholder `export {}` stubs).

## What's implemented in this slice

| Area | Files |
|------|-------|
| Content IDs (sha256 + base32 CIDs) | `packages/protocol/src/content-id.ts`, `crypto/hash.ts` |
| Codec: envelopes + length-prefixed frames | `packages/protocol/src/codec/*` |
| Content storage + quota | `packages/storage/src/{content-store,memory-store,quota}.ts` |
| Rate limiting | `packages/security/src/rate-limit.ts` |
| Identity (Ed25519, `did:gen2:`, sign/verify) | `packages/identity/src/*` |
| HTTP bridge (publish/fetch/mirror/health) | `apps/node/src/bridge.ts`, `server.ts`, `ui.ts` |
| Discovery v1 (manual peer addressing, peer registry, resolver, routing table) | `packages/discovery/src/*` |
| SDK `NodeClient` (push/fetch/mirror against a peer address) | `packages/sdk/src/node-client.ts` |
| Browser UI (address bar, publisher, viewer, explorer, peers, identity) | `apps/browser/src/*` (vanilla TS, zero deps) |

## Next steps (real roadmap)

- Peer-to-peer discovery beyond manual addressing (DHT/gossip — additive behind L-13).
- Replication/sync beyond on-demand mirroring.
- Bridge operator guide for TLS + CDN deployment.