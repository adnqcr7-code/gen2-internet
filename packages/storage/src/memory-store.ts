/** Content-addressed memory store entry. */

import { computeContentId, type ContentId } from '@gen2/protocol';

export interface StoredContent {
  bytes: Uint8Array;
  createdAt: number;
}

/** Minimal durable/cache abstraction used by ContentStore. */
export interface KeyValueStore {
  has(cid: string): boolean;
  get(cid: string): StoredContent | undefined;
  /** Returns the content id the bytes hash to. */
  put(bytes: Uint8Array): ContentId;
  delete(cid: string): boolean;
  readonly size: number;
  cids(): string[];
  clear(): void;
}

export class MemoryStore implements KeyValueStore {
  private readonly map = new Map<string, StoredContent>();

  has(cid: string): boolean {
    return this.map.has(cid);
  }

  get(cid: string): StoredContent | undefined {
    return this.map.get(cid);
  }

  put(bytes: Uint8Array): ContentId {
    const cid = computeContentId(bytes);
    this.map.set(cid, {
      bytes: bytes.slice(),
      createdAt: Date.now(),
    });
    return cid;
  }

  delete(cid: string): boolean {
    return this.map.delete(cid);
  }

  get size(): number {
    return this.map.size;
  }

  cids(): string[] {
    return [...this.map.keys()];
  }

  clear(): void {
    this.map.clear();
  }
}