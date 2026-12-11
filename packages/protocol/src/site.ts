import { isContentId } from './content-id.ts';

/**
 * GEN2 websites (SPEC.md L-22): a site is a manifest content object
 * mapping paths to file cids. The signed name points at the manifest;
 * updating the site = new manifest + next seq. Every file is verified
 * by hash when served, so a node cannot swap a site's bytes.
 */

export interface SiteFile {
  cid: string;
  type: string;
  size: number;
}

export interface SiteManifest {
  gen2site: 1;
  index: string;
  files: Record<string, SiteFile>;
}

export const MAX_SITE_FILES = 500;
const PATH_RE = /^[a-zA-Z0-9][a-zA-Z0-9._\-/]*$/;

export function isSitePath(path: string): boolean {
  return (
    path.length <= 200 &&
    PATH_RE.test(path) &&
    !path.includes('..') &&
    !path.includes('//')
  );
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
};

export function siteFileType(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return TYPES[ext] ?? 'application/octet-stream';
}

export function buildSiteManifest(
  files: Record<string, SiteFile>,
  index = 'index.html',
): SiteManifest {
  const entries = Object.entries(files);
  if (entries.length === 0 || entries.length > MAX_SITE_FILES) {
    throw new TypeError(`site needs 1..${MAX_SITE_FILES} files`);
  }
  for (const [path, file] of entries) {
    if (!isSitePath(path)) throw new TypeError(`invalid site path: ${path}`);
    if (!isContentId(file.cid)) throw new TypeError(`invalid cid for ${path}`);
  }
  if (!files[index]) throw new TypeError(`index file missing: ${index}`);
  return { gen2site: 1, index, files };
}

export function encodeSiteManifest(manifest: SiteManifest): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(manifest));
}

/** Parse + validate manifest bytes; null when not a valid GEN2 site. */
export function parseSiteManifest(bytes: Uint8Array): SiteManifest | null {
  if (bytes.byteLength > 1024 * 1024) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as SiteManifest;
    if (parsed.gen2site !== 1 || typeof parsed.index !== 'string') return null;
    return buildSiteManifest(parsed.files, parsed.index);
  } catch {
    return null;
  }
}
