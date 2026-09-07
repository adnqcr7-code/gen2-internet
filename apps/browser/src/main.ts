/**
 * GEN2 Browser entry point: mount the app shell into #app.
 */

import { App } from './app.ts';

function boot(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('GEN2 browser: #app root element is missing');
  new App(root).start();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
