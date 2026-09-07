/**
 * Creator card: authorship panel for viewed content. Shows the signer DID,
 * the envelope label, and what the signature actually proves.
 */

import type { ProvenanceStatus } from '../provenance.ts';
import { escapeHtml, shortId } from '../security.ts';

export function creatorCardHtml(provenance: ProvenanceStatus | null): string {
  if (!provenance) {
    return `<div class="g2-card"><h2>Author</h2><p class="g2-muted g2-small">Checking…</p></div>`;
  }
  if (provenance.kind === 'signed-verified') {
    return `<div class="g2-card"><h2>Author <span class="tag live">signed</span></h2>
      <p class="mono g2-small" style="word-break:break-all">${escapeHtml(provenance.did)}</p>
      ${
        provenance.label
          ? `<p class="g2-small">Label: <strong>${escapeHtml(provenance.label)}</strong></p>`
          : ''
      }
      <p class="g2-muted g2-small">This signature proves the holder of
      <span class="mono">${escapeHtml(shortId(provenance.did))}</span>
      authorized these exact bytes. It says nothing about whether the content is true —
      judge by behavior, provenance, and reputation, not by origin.</p></div>`;
  }
  if (provenance.kind === 'signed-invalid') {
    return `<div class="g2-card"><h2>Author <span class="tag bad">invalid</span></h2>
      <p class="mono g2-small" style="word-break:break-all">${escapeHtml(provenance.did)}</p>
      <p class="g2-muted g2-small">Signature check failed: ${escapeHtml(
        provenance.reason,
      )}. Treat this content as unsigned.</p></div>`;
  }
  if (provenance.kind === 'malformed') {
    return `<div class="g2-card"><h2>Author <span class="tag bad">error</span></h2>
      <p class="g2-muted g2-small">Signed envelope is malformed: ${escapeHtml(
        provenance.reason,
      )}.</p></div>`;
  }
  return `<div class="g2-card"><h2>Author</h2>
    <p class="g2-muted g2-small">No signature attached. Anyone can publish;
    unsigned content is normal here — verify the hash, not the author.</p></div>`;
}
