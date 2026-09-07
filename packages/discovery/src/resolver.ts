import { isPeerAddress, parsePeerAddress, type PeerAddress } from './peer.ts';
import type { PeerRegistry } from './peer-table.ts';

/**
 * Resolves a user-supplied handle (a local name or a raw http(s) URL) to a
 * concrete peer address. Resolution order:
 *
 *   1. If the input is already a valid http(s) address, use it as-is.
 *   2. Otherwise look it up in the local registry by name.
 *   3. If neither matches, reject.
 *
 * This is intentionally "manual addressing": no network, no central
 * directory. Every node resolves only what it was configured to know
 * (SPEC.md L-13).
 */
export class PeerResolver {
  private readonly registry?: PeerRegistry;

  constructor(registry?: PeerRegistry) {
    this.registry = registry;
  }

  resolve(input: string): PeerAddress {
    if (typeof input !== 'string') {
      throw new TypeError('peer handle must be a string');
    }
    if (isPeerAddress(input)) {
      return parsePeerAddress(input);
    }
    const named = this.registry?.get(input);
    if (named !== undefined) return named;
    throw new Error(`unknown peer or invalid address: ${JSON.stringify(input)}`);
  }

  /** True if `input` is resolvable right now. */
  canResolve(input: string): boolean {
    try {
      this.resolve(input);
      return true;
    } catch {
      return false;
    }
  }
}