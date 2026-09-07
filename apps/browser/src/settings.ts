/**
 * Client settings: node URL + UI preferences, persisted to localStorage.
 */

const SETTINGS_KEY = 'gen2.browser.settings.v1';

export interface BrowserSettings {
  /** Base URL of the GEN2 bridge node the UI talks to. */
  nodeUrl: string;
  /** Compact CIDs in lists (head…tail) instead of full strings. */
  compactCids: boolean;
}

function defaults(): BrowserSettings {
  const origin =
    typeof location !== 'undefined' && location.origin.startsWith('http')
      ? location.origin
      : 'http://127.0.0.1:4545';
  return { nodeUrl: origin, compactCids: true };
}

function readStored(): Partial<BrowserSettings> {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<BrowserSettings>;
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

/** Load settings merged over defaults. */
export function loadSettings(): BrowserSettings {
  return { ...defaults(), ...readStored() };
}

/** Persist the full settings object. */
export function saveSettings(settings: BrowserSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage full/blocked: settings simply don't persist. Non-fatal.
  }
}
