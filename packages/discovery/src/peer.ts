/**
 * Peer addressing primitives for GEN2's v1 "manual peer addressing" discovery
 * (SPEC.md L-13). A peer address is a bare http(s) origin — the reachable
 * root of a GEN2 node/bridge. There is no path, query, or fragment.
 */

/** A reachable GEN2 node origin, e.g. `http://127.0.0.1:4545`. Branded. */
export type PeerAddress = string & { readonly __brand: 'PeerAddress' };

const SCHEME_RE = /^https?:\/\//i;

/** True if `value` is a well-formed http(s) peer address. */
export function isPeerAddress(value: unknown): value is PeerAddress {
  try {
    parsePeerAddress(value as string);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate + normalize an http(s) origin into a `PeerAddress`.
 * Accepts both `http://host` and `http://host/`; normalizes trailing slashes
 * and rejects any path/query/hash (a peer is addressed at its origin).
 */
export function parsePeerAddress(input: string): PeerAddress {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new TypeError(`peer address must be a non-empty string, got ${JSON.stringify(input)}`);
  }
  const trimmed = input.trim();
  if (!SCHEME_RE.test(trimmed)) {
    throw new TypeError(`peer address must be an http(s) URL, got ${JSON.stringify(input)}`);
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch (cause) {
    throw new TypeError(`invalid peer address ${JSON.stringify(input)}`, { cause });
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError(`peer address must use http(s), got ${url.protocol}`);
  }
  const origin = url.origin; // scheme://host:port
  // Relay address (L-32): <relay origin>/relay/<id> reaches a home
  // node behind a router. Everything else must be a bare origin.
  const relay = url.pathname.match(/^\/relay\/([a-z0-9]{8,64})\/?$/);
  if (relay) return `${origin}/relay/${relay[1]}` as PeerAddress;
  return origin as PeerAddress;
}