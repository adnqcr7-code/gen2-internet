/**
 * Content card: one row in lists (explore / recent). Fetches a short text
 * preview, verifies the hash client-side, and links to the viewer.
 */

import { BridgeClient } from '../network.ts';
import { decodeText, formatBytes, looksLikeText, verifyBytesAgainstCid } from '../content.ts';
import { escapeHtml, shortId } from '../security.ts';
import { routeHref } from '../router.ts';

export interface ContentCardOptions {
  cid: string;
  client: BridgeClient;
  compact: boolean;
  flagged?: string;
  onUnflag?: (cid: string) => void;
}

const PREVIEW_CHARS = 140;

/** Render a content card into `host`. Cleans up on re-render. */
export async function mountContentCard(host: HTMLElement, options: ContentCardOptions): Promise<void> {
  const { cid, client, compact } = options;
  const label = compact ? shortId(cid) : cid;
  host.className = 'g2-list-item';
  host.innerHTML = `
    <span class="grow mono g2-small"><a href="${routeHref({ name: 'view', cid })}">${escapeHtml(
      label,
    )}</a></span>
    <span class="g2-badge"><span class="g2-dot"></span>loading…</span>`;

  const badge = host.querySelector('.g2-badge') as HTMLElement;
  if (options.flagged !== undefined) {
    const note = document.createElement('span');
    note.className = 'g2-small g2-muted';
    note.textContent = `flagged: ${options.flagged}`;
    host.appendChild(note);
    if (options.onUnflag) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'g2-copy';
      btn.textContent = 'unflag';
      btn.addEventListener('click', () => options.onUnflag?.(cid));
      host.appendChild(btn);
    }
  }

  try {
    const bytes = await client.fetchBytes(cid);
    const ok = await verifyBytesAgainstCid(bytes, cid);
    let preview = `${formatBytes(bytes.byteLength)} · binary`;
    if (looksLikeText(bytes)) {
      const text = decodeText(bytes).replace(/\s+/g, ' ').trim();
      preview = text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}…` : text || '(empty)';
    }
    badge.className = ok ? 'g2-badge verified' : 'g2-badge failed';
    badge.innerHTML = `<span class="g2-dot"></span>${ok ? escapeHtml(preview) : 'hash mismatch'}`;
  } catch {
    badge.className = 'g2-badge failed';
    badge.innerHTML = `<span class="g2-dot"></span>unavailable`;
  }
}
