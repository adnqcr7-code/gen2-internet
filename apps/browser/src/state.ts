/**
 * Client state: node URL, current identity, recent CIDs, local flags,
 * and the off-chain tip ledger. All persisted to localStorage.
 */

import type { TipRecord } from './payments.ts';

const STATE_KEY = 'gen2.browser.state.v1';
const MAX_RECENT = 40;

export interface BrowserStateShape {
  /** Currently selected local identity DID (or null). */
  activeIdentityDid: string | null;
  /** Recently published/viewed CIDs, most-recent first. */
  recentCids: string[];
  /** Locally flagged (hidden) CIDs with reasons. */
  flagged: Record<string, string>;
  /** Off-chain tip intentions (not settled on any chain). */
  tips: TipRecord[];
}

function emptyState(): BrowserStateShape {
  return { activeIdentityDid: null, recentCids: [], flagged: {}, tips: [] };
}

function readStored(): BrowserStateShape {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as Partial<BrowserStateShape>;
    const base = emptyState();
    return {
      activeIdentityDid:
        typeof parsed.activeIdentityDid === 'string' ? parsed.activeIdentityDid : null,
      recentCids: Array.isArray(parsed.recentCids)
        ? parsed.recentCids.filter((c): c is string => typeof c === 'string').slice(0, MAX_RECENT)
        : [],
      flagged:
        parsed.flagged && typeof parsed.flagged === 'object' ? { ...parsed.flagged } : {},
      tips: Array.isArray(parsed.tips) ? parsed.tips : [],
    };
  } catch {
    return emptyState();
  }
}

type Listener = (state: BrowserStateShape) => void;

/** Tiny observable store for UI state. */
export class BrowserState {
  private shape: BrowserStateShape = readStored();
  private listeners = new Set<Listener>();

  get snapshot(): BrowserStateShape {
    return this.shape;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(this.shape));
    } catch {
      // Ignore persistence failures; in-memory state still works.
    }
    for (const listener of this.listeners) listener(this.shape);
  }

  setActiveIdentity(did: string | null): void {
    this.shape = { ...this.shape, activeIdentityDid: did };
    this.emit();
  }

  rememberCid(cid: string): void {
    const rest = this.shape.recentCids.filter(c => c !== cid);
    this.shape = { ...this.shape, recentCids: [cid, ...rest].slice(0, MAX_RECENT) };
    this.emit();
  }

  flagCid(cid: string, reason: string): void {
    this.shape = { ...this.shape, flagged: { ...this.shape.flagged, [cid]: reason } };
    this.emit();
  }

  unflagCid(cid: string): void {
    const flagged = { ...this.shape.flagged };
    delete flagged[cid];
    this.shape = { ...this.shape, flagged };
    this.emit();
  }

  recordTip(tip: TipRecord): void {
    this.shape = { ...this.shape, tips: [tip, ...this.shape.tips] };
    this.emit();
  }
}
