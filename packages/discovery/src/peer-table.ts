import { parsePeerAddress, type PeerAddress } from './peer.ts';
import type { PeerRecord } from './types.ts';

/**
 * A local registry of manually-addressed peers (SPEC.md L-13). Names are
 * local conveniences (e.g. "alice", "relay-west"); they are not global
 * identifiers. The same address can be registered under several names.
 */
export class PeerRegistry {
  private readonly byName = new Map<string, PeerAddress>();

  /** Register a peer by local name; returns the normalized address. */
  add(name: string, address: string | PeerAddress): PeerAddress {
    if (typeof name !== 'string' || name.trim() === '') {
      throw new TypeError('peer name must be a non-empty string');
    }
    const parsed = parsePeerAddress(address as string);
    this.byName.set(name.trim(), parsed);
    return parsed;
  }

  /** Look up a peer by its local name. */
  get(name: string): PeerAddress | undefined {
    return this.byName.get(name);
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  remove(name: string): boolean {
    return this.byName.delete(name);
  }

  /** All registered peers, newest-first, as local records. */
  list(): PeerRecord[] {
    return [...this.byName.entries()]
      .reverse()
      .map(([name, address]) => ({ name, address }));
  }

  /** The distinct addresses currently registered. */
  addresses(): PeerAddress[] {
    return [...new Set(this.byName.values())];
  }

  get size(): number {
    return this.byName.size;
  }

  clear(): void {
    this.byName.clear();
  }
}