#!/usr/bin/env node
// GEN2 real test runner: builds workspace output first (so @gen2/* bare
// specifiers resolve to dist), then runs node --test over test files.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const tsc = join(root, 'node_modules', 'typescript', 'lib', 'tsc.js');

const build = spawnSync(process.execPath, [tsc, '-b'], {
  cwd: root,
  stdio: 'inherit',
});
if (build.status !== 0) {
  console.error('Build failed; aborting test run.');
  process.exit(build.status ?? 1);
}

const tests = spawnSync(
  process.execPath,
  ['--test', join('tests', '**', '*.test.ts')],
  { cwd: root, stdio: 'inherit' },
);
process.exit(tests.status ?? 1);