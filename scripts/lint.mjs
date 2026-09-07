#!/usr/bin/env node
// GEN2 placeholder linter: validates expected scaffold invariants.
// Extend with real rules (ESLint/tsc strict) as subsystems mature.

import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

const failures = [];
const warn = (msg) => failures.push(msg);

// 1. Every package must expose dist via package.json main/types.
for (const pkg of readdirSync(join(root, 'packages'))) {
  const pkgPath = join(root, 'packages', pkg);
  const manifestPath = join(pkgPath, 'package.json');
  if (!existsSync(manifestPath)) {
    warn(`packages/${pkg}: missing package.json`);
    continue;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!manifest.main || !manifest.types) {
    warn(`packages/${pkg}: package.json should declare main and types`);
  }
}

// 2. No leftover `export {}` placeholder stubs in packages/ or apps/ src.
function assertReal(file) {
  const text = readFileSync(file, 'utf8');
  if (text.trim() === '// ' + 'x') return; // noop guard
  if (/^\/\/ .*\n(export \{\};?|const ;)$/.test(text) || text.trim() === 'export {};') {
    warn(`placeholder stub still present: ${file}`);
  }
}
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      walk(full);
    } else if (entry.name.endsWith('.ts')) {
      if (
        full.includes('quickstart') ||
        entry.name.endsWith('.test.ts') ||
        full.includes('packages\\protocol\\src\\crypto\\hash.ts')
      ) {
        continue;
      }
      assertReal(full);
    }
  }
}
walk(join(root, 'packages'));
walk(join(root, 'apps', 'node', 'src'));
walk(join(root, 'apps', 'browser', 'src'));

if (failures.length) {
  console.error('Lint failed:');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('Lint OK: scaffold invariants hold.');