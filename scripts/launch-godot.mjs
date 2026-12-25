/**
 * Launches the Godot 4.8 Forward+ client or 3D editor for 《幸福里 404：百鬼夜签》.
 *
 * Usage:
 *   node scripts/launch-godot.mjs                # Launch game (lobby + one-click explore)
 *   node scripts/launch-godot.mjs --explore      # Jump straight into 1999 rainy district
 *   node scripts/launch-godot.mjs --editor       # Open Godot 4.8 visual 3D editor
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PROJECT_DIR = path.join(ROOT, 'godot-client');

const CANDIDATES = [
  process.env.GODOT_EXE,
  'F:/Godot/4.8-stable/Godot_v4.8-stable_win64.exe',
  'F:/Godot/4.8-stable/Godot_v4.8-stable_win64_console.exe',
].filter(Boolean);

const godotExe = CANDIDATES.find((p) => fs.existsSync(p));
if (!godotExe) {
  console.error('[launch-godot] Godot 4.8 executable not found. Set GODOT_EXE or install to F:/Godot/4.8-stable/.');
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
const openEditor = rawArgs.includes('--editor');
const passThrough = rawArgs.filter((a) => a !== '--editor');

const godotArgs = openEditor
  ? ['-e', '--path', PROJECT_DIR]
  : ['--path', PROJECT_DIR, '--', ...passThrough];

console.log(`[launch-godot] ${godotExe} ${godotArgs.join(' ')}`);
const child = spawn(godotExe, godotArgs, { detached: true, stdio: 'ignore' });
child.unref();
