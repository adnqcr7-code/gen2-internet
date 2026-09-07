/**
 * Payments (client prototype): an explicit OFF-CHAIN ledger of tip
 * intentions. No chain, no settlement, no real money moves here — every
 * record is labeled `offchain-intent` so nothing can be mistaken for a
 * settled payment. A future @gen2/payments integration can consume it.
 */

export const TIP_LEDGER_VERSION = 1;

export interface TipRecord {
  v: 1;
  kind: 'offchain-intent';
  /** CID the tip is attached to. */
  cid: string;
  /** Optional recipient DID. */
  toDid?: string;
  /** Human amount label, e.g. "5 GEN" (free-form, unsettled). */
  amount: string;
  note?: string;
  createdAt: number;
}

/** Parse a tip amount label; returns null when it looks invalid. */
export function parseTipAmount(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 32) return null;
  if (!/^[0-9]+(\.[0-9]{1,8})?\s*[A-Za-z]{1,8}$/.test(trimmed)) return null;
  return trimmed;
}

/** Build a tip record (validates inputs, throws on bad data). */
export function createTip(input: {
  cid: string;
  amount: string;
  toDid?: string;
  note?: string;
}): TipRecord {
  const amount = parseTipAmount(input.amount);
  if (!amount) throw new Error('Tip amount must look like "5 GEN"');
  if (!input.cid) throw new Error('Tip needs a target cid');
  return {
    v: TIP_LEDGER_VERSION,
    kind: 'offchain-intent',
    cid: input.cid,
    ...(input.toDid ? { toDid: input.toDid } : {}),
    amount,
    ...(input.note?.trim() ? { note: input.note.trim().slice(0, 280) } : {}),
    createdAt: Date.now(),
  };
}

/** Export the local ledger as downloadable JSON. */
export function exportLedger(tips: TipRecord[]): string {
  return JSON.stringify({ v: TIP_LEDGER_VERSION, exportedAt: new Date().toISOString(), tips }, null, 2);
}
