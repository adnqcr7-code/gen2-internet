#!/usr/bin/env node
// GEN2 scaffold placeholder report: lists files still marked as stubs,
// and the subsystem counts. Exit code 0; informational only.

import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

function isStub(text) {
  return (
    text.trim() === 'export {};' ||
    text.trim() === '// placeholder' ||
    text.trim() === '// stub'
  );
}

function walk(dir, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      walk(full, out);
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      const text = readFileSync(full, 'utf8');
      if (isStub(text)) out.push(full);
    }
  }
}

const stubs = [];
walk(join(root, 'packages'), stubs);
walk(join(root, 'apps'), stubs);
walk(join(root, 'tests'), stubs);

if (stubs.length === 0) {
  console.log('No placeholder stubs remain.');
  process.exit(0);
}

console.log(`Placeholder stubs remaining (${stubs.length}):`);
for (const s of stubs) console.log('  - ' + s);
console.log('Implement these one vertical slice at a time per SPEC.md.');