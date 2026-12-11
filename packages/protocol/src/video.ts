import { isContentId } from './content-id.ts';

/**
 * GEN2 video (SPEC L-28, roadmap Stage 4): a video is a manifest of
 * chunk cids. Chunks replicate like any content; any node streams by
 * assembling only the chunks a viewer's range request touches, each
 * hash-verified. Channels are signed names / person pages; watching
 * is free, no ads, no tracking (L-23).
 */

export const VIDEO_CHUNK_BYTES = 256 * 1024;
export const MAX_VIDEO_CHUNKS = 100_000; // ~25 GB

export interface VideoManifest {
  gen2video: 1;
  type: string;
  size: number;
  chunkBytes: number;
  chunks: string[];
}

export function buildVideoManifest(input: {
  type: string;
  size: number;
  chunks: string[];
  chunkBytes?: number;
}): VideoManifest {
  const chunkBytes = input.chunkBytes ?? VIDEO_CHUNK_BYTES;
  if (!input.type.startsWith('video/')) throw new TypeError('not a video type');
  if (input.chunks.length === 0 || input.chunks.length > MAX_VIDEO_CHUNKS) {
    throw new TypeError('bad chunk count');
  }
  for (const cid of input.chunks) {
    if (!isContentId(cid)) throw new TypeError(`invalid chunk cid ${cid}`);
  }
  const expected = Math.ceil(input.size / chunkBytes);
  if (expected !== input.chunks.length) {
    throw new TypeError('chunk count does not match size');
  }
  return {
    gen2video: 1,
    type: input.type,
    size: input.size,
    chunkBytes,
    chunks: input.chunks,
  };
}

export function encodeVideoManifest(manifest: VideoManifest): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(manifest));
}

export function parseVideoManifest(bytes: Uint8Array): VideoManifest | null {
  if (bytes.byteLength > 8 * 1024 * 1024) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as VideoManifest;
    if (parsed.gen2video !== 1) return null;
    return buildVideoManifest(parsed);
  } catch {
    return null;
  }
}

/** Chunk indexes covering [start, end] inclusive. */
export function chunksForRange(
  manifest: VideoManifest,
  start: number,
  end: number,
): number[] {
  const first = Math.floor(start / manifest.chunkBytes);
  const last = Math.floor(end / manifest.chunkBytes);
  const out: number[] = [];
  for (let i = first; i <= last && i < manifest.chunks.length; i++) out.push(i);
  return out;
}
