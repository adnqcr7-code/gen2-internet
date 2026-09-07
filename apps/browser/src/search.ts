/**
 * Local search over the node's content list: substring match over CIDs,
 * newest-first ordering is left to the caller (bridge has no timestamps).
 */

export interface SearchableItem {
  cid: string;
}

/** Case-insensitive substring filter; empty query returns everything. */
export function filterCids<T extends SearchableItem>(items: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  return items.filter(item => item.cid.toLowerCase().includes(q));
}

/** Rank exact/prefix matches first, then the rest in input order. */
export function rankCids<T extends SearchableItem>(items: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  const exact: T[] = [];
  const prefix: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    const cid = item.cid.toLowerCase();
    if (cid === q) exact.push(item);
    else if (cid.startsWith(q)) prefix.push(item);
    else if (cid.includes(q)) rest.push(item);
  }
  return [...exact, ...prefix, ...rest];
}
