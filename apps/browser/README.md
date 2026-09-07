# GEN2 Browser

A content-addressed web client for the GEN2 network. Served directly by the
node bridge — open `http://127.0.0.1:4545/` while a node runs (`npm run dev`).

## What it does

- **Address bar** — paste any `g2…` content id (or `/c/<cid>` URL) to open it.
- **Publish** — write text/JSON, see the live content-address preview, and
  publish to the node. Optionally sign with a local `did:gen2:` identity.
- **Viewer** — fetches bytes, re-hashes them locally, and shows integrity +
  authorship badges before rendering anything.
- **Explore** — lists everything stored on the node with search and verify.
- **Peers** — point the UI at any node, check health, mirror content across.
- **Identity** — generate Ed25519 `did:gen2:` keys that never leave the
  browser; sign publishes; verify other authors' signatures.
- **Flags & tips** — local-only content flags and an off-chain tip ledger
  (nothing leaves the browser; nothing settles).

## Architecture notes

- Vanilla TypeScript + DOM, **zero runtime dependencies, no bundler**.
- Self-contained client crypto: SHA-256 via WebCrypto, base32 + `g2` CIDs
  matching `@gen2/protocol`, Ed25519 via WebCrypto (graceful fallback to
  unsigned publishing where unsupported).
- Compiles with `tsc -b` to `apps/browser/dist/*.js` (native ESM, relative
  imports only) plus `public/index.html`; the bridge serves `/` and `/ui/*`.
- State (settings, identity JWKs, recents, flags, tips) lives in
  `localStorage` under `gen2.browser.*` keys.
