/**
 * Permissions UX: explicit confirmations before consequential actions
 * (publish, mirror, identity deletion). Renders a modal and resolves
 * true only on deliberate confirmation.
 */

import { escapeHtml } from './security.ts';

export interface ConfirmOptions {
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
}

function removeModal(): void {
  document.querySelector('.g2-modal-backdrop')?.remove();
}

/** Show a modal confirm dialog; resolves true when confirmed. */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  removeModal();
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'g2-modal-backdrop';
    backdrop.innerHTML = `
      <div class="g2-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(options.title)}">
        <h2>${escapeHtml(options.title)}</h2>
        <p class="g2-muted">${escapeHtml(options.body)}</p>
        <div class="g2-actions">
          <button type="button" class="g2-btn primary" data-act="ok">${
            escapeHtml(options.confirmLabel ?? 'Confirm')
          }</button>
          <button type="button" class="g2-btn ghost" data-act="cancel">Cancel</button>
        </div>
      </div>`;
    const okButton = backdrop.querySelector('[data-act="ok"]') as HTMLButtonElement;
    if (options.danger) okButton.classList.add('danger');

    const done = (value: boolean): void => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') done(false);
    };
    backdrop.addEventListener('click', event => {
      const target = event.target as HTMLElement;
      if (target === backdrop) done(false);
      else if (target.closest('[data-act="ok"]')) done(true);
      else if (target.closest('[data-act="cancel"]')) done(false);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(backdrop);
    okButton.focus();
  });
}

/** Non-blocking toast notice that fades after a few seconds. */
export function toast(message: string, kind: 'ok' | 'error' | 'info' = 'info'): void {
  const el = document.createElement('div');
  el.className = 'g2-toast';
  el.setAttribute('role', 'status');
  el.dataset.kind = kind;
  el.textContent = message;
  Object.assign(el.style, {
    position: 'fixed',
    bottom: '22px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '200',
    padding: '10px 18px',
    borderRadius: '999px',
    fontSize: '13.5px',
    fontWeight: '700',
    color: kind === 'error' ? '#fecdd3' : kind === 'ok' ? '#a7f3d0' : '#a5f3fc',
    background: '#0c1322',
    border: `1px solid ${
      kind === 'error' ? 'rgba(251,113,133,.6)' : kind === 'ok' ? 'rgba(52,211,153,.6)' : 'rgba(34,211,238,.5)'
    }`,
    boxShadow: '0 12px 40px rgba(2,6,18,.65)',
  });
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 3200);
}
