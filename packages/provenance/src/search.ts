import type { Attestation } from './attestation.ts';

/**
 * Search over signed metadata (SPEC.md L-19). Only verified attestations
 * are indexed, so titles/tags in results are exactly what the author
 * signed — nobody can stuff someone else's content with fake keywords.
 * Ranking is transparent and replaceable: exact tag > title word >
 * substring, newest first on ties. No engagement signals, ever.
 */

export interface SearchHit {
  attestation: Attestation;
  score: number;
}

function terms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9-_]+/)
    .filter(Boolean)
    .slice(0, 8);
}

/** Score one attestation against a query; 0 means no match. */
export function scoreAttestation(query: string, a: Attestation): number {
  const wanted = terms(query);
  if (wanted.length === 0) return 0;
  const title = (a.title ?? '').toLowerCase();
  const titleWords = new Set(title.split(/[^a-z0-9-_]+/).filter(Boolean));
  const tags = new Set(a.tags ?? []);
  const note = (a.note ?? '').toLowerCase();
  let score = 0;
  for (const term of wanted) {
    if (tags.has(term)) score += 10;
    else if (titleWords.has(term)) score += 6;
    else if (title.includes(term)) score += 3;
    else if ([...tags].some(tag => tag.includes(term))) score += 2;
    else if (note.includes(term)) score += 1;
    else return 0; // every term must match somewhere
  }
  return score;
}

export function searchAttestations(
  attestations: Attestation[],
  query: string,
  limit = 20,
): SearchHit[] {
  return attestations
    .map(attestation => ({
      attestation,
      score: scoreAttestation(query, attestation),
    }))
    .filter(hit => hit.score > 0)
    .sort(
      (x, y) =>
        y.score - x.score ||
        y.attestation.createdAt - x.attestation.createdAt,
    )
    .slice(0, Math.max(1, Math.min(limit, 100)));
}
