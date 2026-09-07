/**
 * Identity badge: shows the active local DID (short form) or a prompt
 * to create one. Clicking jumps to the identity manager.
 */

import { escapeHtml, shortId } from '../security.ts';
import { navigate } from '../router.ts';

export function mountIdentityBadge(host: HTMLElement, getActiveDid: () => string | null): void {
  const render = (): void => {
    const did = getActiveDid();
    host.innerHTML = did
      ? `<button type="button" class="g2-badge signed" title="${escapeHtml(
          did,
        )}"><span class="g2-dot"></span>${escapeHtml(shortId(did))}</button>`
      : `<button type="button" class="g2-badge"><span class="g2-dot"></span>no identity</button>`;
    const button = host.querySelector('button') as HTMLButtonElement;
    button.addEventListener('click', () => navigate({ name: 'identity' }));
  };
  render();
  // Re-render hook for the app shell after identity changes.
  (host as HTMLElement & { refreshIdentity?: () => void }).refreshIdentity = render;
}
