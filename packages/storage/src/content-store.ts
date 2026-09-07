/** Content-addressable store built on a KeyValueStore with verification + quota. */

import { verifyContent, type ContentId } from '@gen2/protocol';
import { MemoryStore, type KeyValueStore } from './memory-store.ts';
import { Quota } from './quota.ts';

export interface StoreOptions {
  maxBytes?: number;
  maxItems?: number;
  /** Backing store: MemoryStore (default) or a FileStore for durability. */
  backend?: KeyValueStore;
}

export class ContentStore {
  private readonly store: KeyValueStore;
  private readonly quota?: Quota;

  constructor(options: StoreOptions = {}) {
    this.store = options.backend ?? new MemoryStore();
    if (options.maxBytes !== undefined || options.maxItems !== undefined) {
      this.quota = new Quota({
        maxBytes: options.maxBytes ?? Infinity,
        maxItems: options.maxItems ?? Infinity,
      });
    }
  }

  put(bytes: Uint8Array): ContentId {
    if (this.quota) {
      const status = this.quota.reserve(bytes.byteLength);
      if (!status.withinLimits) {
        throw new QuotaExceededError(status.usedBytes, status.itemCount);
      }
    }
    try {
      return this.store.put(bytes);
    } catch (err) {
      this.quota?.release(bytes.byteLength);
      throw err;
    }
  }

  get(cid: unknown): Uint8Array | undefined {
    if (typeof cid !== 'string') return undefined;
    const entry = this.store.get(cid);
    return entry?.bytes;
  }

  /** Get and verify integrity against the CID. Throws on mismatch. */
  getVerified(cid: unknown): Uint8Array {
    if (typeof cid !== 'string') throw new TypeError('getVerified: invalid cid');
    const bytes = this.get(cid);
    if (!bytes) throw new NotFoundError(cid);
    verifyContent(cid, bytes);
    return bytes;
  }

  has(cid: unknown): boolean {
    return typeof cid === 'string' && this.store.has(cid);
  }

  delete(cid: unknown): boolean {
    if (typeof cid !== 'string') return false;
    const entry = this.store.get(cid);
    if (!entry) return false;
    if (this.quota) this.quota.release(entry.bytes.byteLength);
    return this.store.delete(cid);
  }

  cids(): string[] {
    return this.store.cids();
  }

  get size(): number {
    return this.store.size;
  }
}

export class NotFoundError extends Error {
  readonly cid: string;

  constructor(cid: string) {
    super(`content not found: ${cid}`);
    this.cid = cid;
    this.name = 'NotFoundError';
  }
}

export class QuotaExceededError extends Error {
  readonly usedBytes: number;
  readonly items: number;

  constructor(usedBytes: number, items: number) {
    super(`quota exceeded: ${usedBytes} bytes, ${items} items`);
    this.usedBytes = usedBytes;
    this.items = items;
    this.name = 'QuotaExceededError';
  }
}