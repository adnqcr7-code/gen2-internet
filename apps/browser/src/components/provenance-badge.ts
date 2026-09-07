/**
 * Provenance badge: integrity + authorship status for stored bytes.
 */

import type { ProvenanceStatus } from '../provenance.ts';
import { escapeHtml, shortId } from '../security.ts';

export function provenanceBadgeHtml(
  integrityOk: boolean | null,
  provenance: ProvenanceStatus | null,
): string {
  if (integrityOk === null || provenance === null) {
    return `<span class="g2-badge"><span class="g2-dot"></span>verifying…</span>`;
  }
  if (!integrityOk) {
    return `<span class="g2-badge failed"><span class="g2-dot"></span>integrity failed</span>`;
  }
  switch (provenance.kind) {
    case 'unsigned':
      return `<span class="g2-badge"><span class="g2-dot"></span>unsigned content</span>`;
    case 'signed-verified':
      return `<span class="g2-badge signed"><span class="g2-dot"></span>signed · ${escapeHtml(
        shortId(provenance.did),
      )}</span>`;
    case 'signed-invalid':
      return `<span class="g2-badge failed"><span class="g2-dot"></span>bad signature · ${escapeHtml(
        provenance.reason,
      )}</span>`;
    case 'malformed':
      return `<span class="g2-badge failed"><span class="g2-dot"></span>envelope error · ${escapeHtml(
        provenance.reason,
      )}</span>`;
  }
}

export function integrityBadgeHtml(integrityOk: boolean | null): string {
  if (integrityOk === null) {
    return `<span class="g2-badge"><span class="g2-dot"></span>checking hash…</span>`;
  }
  return integrityOk
    ? `<span class="g2-badge verified"><span class="g2-dot"></span>hash matches cid</span>`
    : `<span class="g2-badge failed"><span class="g2-dot"></span>hash mismatch</span>`;
}
