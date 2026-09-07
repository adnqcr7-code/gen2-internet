/**
 * Network status pill: polls /health, shows online/offline + latency,
 * and re-renders when the node URL changes.
 */

import { BridgeClient } from '../network.ts';

export interface NetworkStatusHandle {
  refresh: () => Promise<void>;
  destroy: () => void;
}

export function mountNetworkStatus(
  host: HTMLElement,
  client: () => BridgeClient,
  pollMs = 15_000,
): NetworkStatusHandle {
  const pill = document.createElement('span');
  pill.className = 'g2-net';
  host.appendChild(pill);

  let alive = true;
  let timer = 0;

  const render = (online: boolean | null, latencyMs?: number): void => {
    pill.classList.toggle('online', online === true);
    pill.classList.toggle('offline', online === false);
    const dot = '<span class="g2-dot"></span>';
    if (online === null) pill.innerHTML = `${dot}<span>checking…</span>`;
    else if (online)
      pill.innerHTML = `${dot}<span>node · ${latencyMs ?? '?'} ms</span>`;
    else pill.innerHTML = `${dot}<span>node unreachable</span>`;
  };

  const refresh = async (): Promise<void> => {
    render(null);
    try {
      const { ok, latencyMs } = await client().health();
      if (alive) render(ok, latencyMs);
    } catch {
      if (alive) render(false);
    }
  };

  const loop = async (): Promise<void> => {
    await refresh();
    if (alive) timer = window.setTimeout(loop, pollMs);
  };
  loop();

  return {
    refresh,
    destroy: () => {
      alive = false;
      window.clearTimeout(timer);
      pill.remove();
    },
  };
}
