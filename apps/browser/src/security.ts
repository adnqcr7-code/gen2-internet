/**
 * Client-side safety rails: HTML escaping, CID/DID validation, and
 * conservative input caps so the UI never trusts remote bytes.
 */

import { isContentId } from './content.ts';

const DID_REGEXP = /^did:gen2:[a-z2-7]{52}$/;

/** Escape a string for safe interpolation into innerHTML templates. */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** True for a structurally valid `did:gen2:` identifier. */
export function isDid(value: unknown): value is string {
  return typeof value === 'string' && DID_REGEXP.test(value);
}

/** Normalize user input that should be a cid; returns null when invalid. */
export function parseCidInput(raw: string): string | null {
  const trimmed = raw.trim();
  // Accept a bare cid or a full /c/<cid> (or full URL ending in it).
  const tail = trimmed.split('/').pop() ?? '';
  const candidate = tail.split(/[?#]/)[0] ?? '';
  return isContentId(candidate) ? candidate : null;
}

/** Parse a node base URL; falls back to the page origin when invalid. */
export function parseNodeUrl(raw: string, fallback: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return fallback;
    return url.origin;
  } catch {
    return fallback;
  }
}

/** Clamp user-provided text to a sane length before hashing/publishing. */
export function clampText(text: string, maxChars = 1_000_000): string {
  return text.length > maxChars ? text.slice(0, maxChars) : text;
}

/** Shorten a long identifier for display, keeping head + tail. */
export function shortId(id: string, head = 10, tail = 6): string {
  if (id.length <= head + tail + 3) return id;
  return `${id.slice(0, head)}…${id.slice(-tail)}`;
}
