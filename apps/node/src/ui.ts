/**
 * GEN2 Browser web UI served by the node bridge.
 *
 * The browser client (apps/browser) compiles to plain ESM + CSS with no
 * bundler. This module serves it:
 *
 *   GET /              -> apps/browser/public/index.html
 *   GET /ui/main.js    -> apps/browser/dist/main.js (ESM entry)
 *   GET /ui/<name>.js  -> any compiled client module (relative imports stay
 *                         inside dist, so no import map is needed)
 *   GET /ui/*.js.map   -> source maps for debugging
 *   GET /ui/styles.css -> concatenated client stylesheets
 *
 * Paths are resolved from this file's location so it works both when the
 * bridge runs from source (node strip-types) and from dist output.
 * Dot-segments are rejected to prevent directory traversal.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerResponse } from 'node:http';

const here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(here, '..', '..', '..');
const BROWSER_DIR = join(REPO_ROOT, 'apps', 'browser');
const PUBLIC_DIR = join(BROWSER_DIR, 'public');
const DIST_DIR = join(BROWSER_DIR, 'dist');
const STYLES_DIR = join(BROWSER_DIR, 'src', 'styles');

const STYLE_FILES = ['base.css', 'layout.css', 'components.css'];

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function mimeFor(filename: string): string {
  if (filename.endsWith('.js.map')) return MIME['.map'] as string;
  const dot = filename.lastIndexOf('.');
  const ext = dot >= 0 ? filename.slice(dot) : '';
  return MIME[ext] ?? 'application/octet-stream';
}

/** True when `target` stays inside `root` after normalization. */
function insideRoot(root: string, target: string): boolean {
  const rel = normalize(target);
  return rel === root || rel.startsWith(root + sep);
}

function send(res: ServerResponse, status: number, contentType: string, body: string | Uint8Array): void {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': String(bytes.byteLength),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(bytes);
}

/** Resolve a /ui/* request to an absolute file, or null when disallowed. */
export function resolveUiAsset(pathname: string): { file: string; mime: string } | null {
  if (!pathname.startsWith('/ui/')) return null;
  const rel = pathname.slice('/ui/'.length);
  if (!rel || rel.includes('\0')) return null;

  if (rel === 'styles.css') {
    return { file: '__styles_bundle__', mime: MIME['.css'] as string };
  }
  // Only compiled modules + maps are servable; never .d.ts or anything else.
  if (!/^[\w\-/]+\.js(\.map)?$/.test(rel)) return null;
  const file = join(DIST_DIR, ...rel.split('/'));
  if (!insideRoot(DIST_DIR, file)) return null;
  return { file, mime: mimeFor(rel) };
}

/**
 * Serve the browser UI. Returns true when the request was handled
 * (even on 404/503), false when the pathname is not a UI route.
 */
export function serveUi(pathname: string, res: ServerResponse): boolean {
  if (pathname === '/' || pathname === '/index.html') {
    const indexFile = join(PUBLIC_DIR, 'index.html');
    if (!existsSync(indexFile)) {
      send(res, 503, 'text/plain; charset=utf-8', 'GEN2 Browser is not built yet (missing public/index.html).');
      return true;
    }
    send(res, 200, MIME['.html'] as string, readFileSync(indexFile));
    return true;
  }

  const asset = resolveUiAsset(pathname);
  if (!asset) return false;

  if (asset.file === '__styles_bundle__') {
    try {
      const css = STYLE_FILES.map(name => readFileSync(join(STYLES_DIR, name), 'utf8')).join('\n');
      send(res, 200, asset.mime, css);
    } catch {
      send(res, 503, 'text/plain; charset=utf-8', 'GEN2 Browser styles are missing.');
    }
    return true;
  }

  if (!existsSync(asset.file)) {
    send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'not_found' }));
    return true;
  }
  send(res, 200, asset.mime, readFileSync(asset.file));
  return true;
}
