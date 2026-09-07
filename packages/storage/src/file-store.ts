/** Durable content-addressed store backed by the filesystem. */

import { readdirSync, existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { computeContentId, type ContentId } from '@gen2/protocol';
import type { KeyValueStore, StoredContent } from './memory-store.ts';

const META_SUFFIX = '.meta';

/** Metadata persisted beside each content file (createdAt). */
interface StoredMeta {
  createdAt: number;
}

export class FileStore implements KeyValueStore {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  has(cid: string): boolean {
    return existsSync(this.pathOf(cid));
  }

  get(cid: string): StoredContent | undefined {
    const path = this.pathOf(cid);
    const metaPath = path + META_SUFFIX;
    if (!existsSync(path)) return undefined;
    const bytes = new Uint8Array(readFileSync(path));
    const createdAt = existsSync(metaPath)
      ? Number(readFileSync(metaPath, 'utf8'))
      : 0;
    return { bytes, createdAt };
  }

  put(bytes: Uint8Array): ContentId {
    const cid = computeContentId(bytes);
    const path = this.pathOf(cid);
    const tmp = path + '.tmp';
    writeFileSync(tmp, bytes);
    writeFileSync(tmp + META_SUFFIX, String(Date.now()), { flag: 'w' });
    if (existsSync(path)) unlinkSync(path);
    if (existsSync(path + META_SUFFIX)) unlinkSync(path + META_SUFFIX);
    renameAtomically(tmp, path);
    renameAtomically(tmp + META_SUFFIX, path + META_SUFFIX);
    return cid;
  }

  private pathOf(cid: string): string {
    return join(this.dir, cid.slice(2)); // strip "g2" prefix for clean filenames
  }

  delete(cid: string): boolean {
    return unlinkBoth(this.pathOf(cid));
  }

  get size(): number {
    return this.cids().length;
  }

  cids(): string[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter((f: string) => !f.endsWith(META_SUFFIX) && !f.endsWith('.tmp') && !f.endsWith('.tmp.meta'))
      .map((f: string) => 'g2' + f);
  }

  clear(): void {
    for (const cid of this.cids()) this.delete(cid);
  }
}

function renameAtomically(from: string, to: string): void {
  if (existsSync(to)) unlinkSync(to);
  renameSync(from, to);
}

function unlinkBoth(path: string): boolean {
  let removed = false;
  for (const p of [path, path + META_SUFFIX]) {
    if (existsSync(p)) {
      unlinkSync(p);
      removed = true;
    }
  }
  return removed;
}