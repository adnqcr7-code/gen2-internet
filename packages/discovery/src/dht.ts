import { createHash, randomBytes } from 'node:crypto';

/**
 * GEN2 DHT (SPEC L-27, roadmap Stage 3): Kademlia-style addressing.
 *
 * Your key is your address: node id = sha256(did). Content keys are
 * sha256(cid). XOR distance decides who is "close" to a key; the k
 * closest nodes store provider records (who holds this cid). Lookup
 * walks hop-by-hop toward the key — no seed, no directory, no IP
 * dependence beyond reaching the first peer.
 */

export const DHT_K = 8;
export const DHT_ALPHA = 3;

export function dhtId(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function xorDistance(a: string, b: string): bigint {
  return BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
}

export interface DhtContact {
  id: string;
  host: string;
  port: number;
  http?: string;
}

export interface DhtRpc {
  findNode(peer: DhtContact, targetId: string): Promise<DhtContact[]>;
  findProviders(peer: DhtContact, key: string): Promise<{ providers: string[]; closer: DhtContact[] }>;
  storeProvider(peer: DhtContact, key: string, provider: string): Promise<void>;
}

const MAX_PROVIDERS_PER_KEY = 32;
const MAX_KEYS = 50_000;

export class DhtNode {
  readonly id: string;
  private contacts = new Map<string, DhtContact>();
  private providers = new Map<string, Set<string>>();
  private rpc: DhtRpc;

  constructor(opts: { did?: string; id?: string; rpc: DhtRpc }) {
    this.id = opts.id ?? (opts.did ? dhtId(opts.did) : randomBytes(32).toString('hex'));
    this.rpc = opts.rpc;
  }

  get size(): number {
    return this.contacts.size;
  }

  addContact(contact: DhtContact): void {
    if (contact.id === this.id || !/^[0-9a-f]{64}$/.test(contact.id)) return;
    this.contacts.set(contact.id, contact);
    if (this.contacts.size > 4096) {
      // Keep the closest contacts to us (k-bucket spirit, simplified).
      const sorted = this.closest(this.id, 4096);
      this.contacts = new Map(sorted.map(c => [c.id, c]));
    }
  }

  closest(targetId: string, count = DHT_K): DhtContact[] {
    return [...this.contacts.values()]
      .sort((a, b) =>
        xorDistance(a.id, targetId) < xorDistance(b.id, targetId) ? -1 : 1,
      )
      .slice(0, count);
  }

  /** Answer find_node: k closest known contacts to the target. */
  handleFindNode(targetId: string): DhtContact[] {
    return this.closest(targetId);
  }

  handleFindProviders(key: string): { providers: string[]; closer: DhtContact[] } {
    return {
      providers: [...(this.providers.get(key) ?? [])],
      closer: this.closest(key),
    };
  }

  handleStoreProvider(key: string, provider: string): void {
    if (this.providers.size >= MAX_KEYS && !this.providers.has(key)) return;
    let set = this.providers.get(key);
    if (!set) {
      set = new Set();
      this.providers.set(key, set);
    }
    if (set.size < MAX_PROVIDERS_PER_KEY) set.add(provider);
  }

  /** Iterative lookup: walk toward the key until nobody is closer. */
  private async lookup(
    targetId: string,
    query: (peer: DhtContact) => Promise<DhtContact[]>,
  ): Promise<DhtContact[]> {
    const seen = new Set<string>([this.id]);
    let candidates = this.closest(targetId, DHT_K);
    for (let round = 0; round < 20; round++) {
      const fresh = candidates.filter(c => !seen.has(c.id)).slice(0, DHT_ALPHA);
      if (fresh.length === 0) break;
      const results = await Promise.allSettled(fresh.map(query));
      for (const peer of fresh) seen.add(peer.id);
      let improved = false;
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        for (const contact of result.value) {
          this.addContact(contact);
          if (!seen.has(contact.id)) improved = true;
        }
      }
      const next = this.closest(targetId, DHT_K);
      const changed = next.some(c => !candidates.some(o => o.id === c.id));
      candidates = next;
      if (!improved && !changed) break;
    }
    return candidates;
  }

  /** Join via one known peer, then learn the neighborhood. */
  async bootstrap(seed: DhtContact): Promise<void> {
    this.addContact(seed);
    await this.lookup(this.id, peer => this.rpc.findNode(peer, this.id));
  }

  /** Announce "I hold this cid" to the k closest nodes to its key. */
  async provide(cid: string, providerAddress: string): Promise<number> {
    const key = dhtId(cid);
    this.handleStoreProvider(key, providerAddress);
    const closest = await this.lookup(key, peer => this.rpc.findNode(peer, key));
    await Promise.allSettled(
      closest.map(peer => this.rpc.storeProvider(peer, key, providerAddress)),
    );
    return closest.length;
  }

  /** Find who holds a cid, walking toward its key. */
  async findProviders(cid: string): Promise<string[]> {
    const key = dhtId(cid);
    const found = new Set<string>(this.providers.get(key) ?? []);
    await this.lookup(key, async peer => {
      const res = await this.rpc.findProviders(peer, key);
      for (const provider of res.providers) found.add(provider);
      return res.closer;
    });
    return [...found];
  }
}
