/**
 * Cross-platform test & quality-gate runner for 《幸福里 404》.
 *
 * Avoids shell glob issues on Windows PowerShell 5.1 where `src/**\/*.test.ts`
 * is not expanded natively.
 *
 * Usage:
 *   node scripts/run-tests.mjs                  # Run all src/**\/*.test.ts
 *   node scripts/run-tests.mjs <file1> [file2]  # Run specific TS test file(s)
 *   node scripts/run-tests.mjs --desktop        # Run desktop unit + smoke tests
 *   node scripts/run-tests.mjs --all            # Run src + desktop tests
 *   node scripts/run-tests.mjs --check          # Run tsc --noEmit + src + desktop tests
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');

const DESKTOP_UNIT_TESTS = [
  'desktop/updateManifest.test.cjs',
  'desktop/displayMode.test.cjs',
  'desktop/updateDiff.test.cjs',
  'desktop/multiplayerServer.test.cjs',
  'desktop/ue5Runtime.test.cjs',
];

const DESKTOP_SMOKE_TESTS = [
  'desktop/updater.smoke.cjs',
  'desktop/updateSwapScript.smoke.cjs',
];

function collectTsTests(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsTests(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

function runOrExit(label, cmd, args) {
  console.log(`\n[check] ${label}`);
  const result = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function runTypecheck() {
  const tscBin = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  runOrExit('TypeScript type check (tsc --noEmit)', process.execPath, [tscBin, '--noEmit']);
}

function runSrcTests(targets) {
  const files = targets.length > 0 ? targets : collectTsTests(SRC_DIR);
  if (files.length === 0) {
    console.log('[check] No TypeScript test files found.');
    return;
  }
  const tsxBin = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  runOrExit(`TypeScript unit tests (${files.length} files)`, process.execPath, [
    tsxBin,
    '--test',
    ...files,
  ]);
}

function runDesktopTests() {
  runOrExit(
    `Desktop unit tests (${DESKTOP_UNIT_TESTS.length} files)`,
    process.execPath,
    ['--test', ...DESKTOP_UNIT_TESTS]
  );
  for (const smoke of DESKTOP_SMOKE_TESTS) {
    runOrExit(`Desktop smoke test (${smoke})`, process.execPath, [smoke]);
  }
}

const rawArgs = process.argv.slice(2);
const flags = new Set(rawArgs.filter((a) => a.startsWith('--')));
const positional = rawArgs.filter((a) => !a.startsWith('--'));

if (flags.has('--check')) {
  runTypecheck();
  runSrcTests(positional);
  runDesktopTests();
} else if (flags.has('--all')) {
  runSrcTests(positional);
  runDesktopTests();
} else if (flags.has('--desktop')) {
  runDesktopTests();
} else {
  runSrcTests(positional);
}
