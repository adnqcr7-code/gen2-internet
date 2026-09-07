/**
 * Report dialog: local-only content flagging. Flags hide a CID from this
 * browser's lists with a reason; nothing is sent anywhere (there is no
 * central moderation authority on GEN2 by design).
 */

import { escapeHtml, shortId } from '../security.ts';

const REASONS = ['spam', 'abuse', 'misleading', 'graphic', 'other'] as const;

export type ReportReason = (typeof REASONS)[number];

/** Prompt for a flag reason; resolves null when cancelled. */
export function promptReport(cid: string): Promise<ReportReason | null> {
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'g2-modal-backdrop';
    backdrop.innerHTML = `
      <div class="g2-modal" role="dialog" aria-modal="true" aria-label="Flag content">
        <h2>Flag ${escapeHtml(shortId(cid))}?</h2>
        <p class="g2-muted g2-small">Flagging hides this content in <em>this browser only</em>.
        GEN2 has no central moderator; flags are your local filter.</p>
        <div class="g2-field"><label for="g2-report-reason">Reason</label>
          <select id="g2-report-reason">
            ${REASONS.map(r => `<option value="${r}">${r}</option>`).join('')}
          </select>
        </div>
        <div class="g2-actions">
          <button type="button" class="g2-btn danger" data-act="ok">Flag locally</button>
          <button type="button" class="g2-btn ghost" data-act="cancel">Cancel</button>
        </div>
      </div>`;
    const select = backdrop.querySelector('select') as HTMLSelectElement;
    const done = (value: ReportReason | null): void => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') done(null);
    };
    backdrop.addEventListener('click', event => {
      const target = event.target as HTMLElement;
      if (target === backdrop) done(null);
      else if (target.closest('[data-act="ok"]')) done(select.value as ReportReason);
      else if (target.closest('[data-act="cancel"]')) done(null);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(backdrop);
    select.focus();
  });
}
