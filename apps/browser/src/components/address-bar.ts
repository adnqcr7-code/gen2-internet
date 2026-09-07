/**
 * Address bar: paste/type a cid (or /c/<cid> URL) and jump to the viewer.
 * Invalid input shakes the field and explains the expected format.
 */

import { parseCidInput } from '../security.ts';
import { navigate } from '../router.ts';

export function mountAddressBar(host: HTMLElement): void {
  host.className = 'g2-addressbar';
  host.innerHTML = `
    <input type="text" inputmode="text" autocomplete="off" spellcheck="false"
      placeholder="Paste a content id  g2…" aria-label="Content address" />
    <button type="button" class="g2-btn primary">Open</button>`;

  const input = host.querySelector('input') as HTMLInputElement;
  const button = host.querySelector('button') as HTMLButtonElement;

  const go = (): void => {
    const cid = parseCidInput(input.value);
    if (!cid) {
      input.setAttribute('aria-invalid', 'true');
      input.style.borderColor = 'var(--bad)';
      input.title = 'Expected a content id like g2… (52 base32 chars)';
      window.setTimeout(() => {
        input.style.borderColor = '';
        input.removeAttribute('aria-invalid');
      }, 1600);
      return;
    }
    navigate({ name: 'view', cid });
    input.select();
  };

  button.addEventListener('click', go);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') go();
  });
}
