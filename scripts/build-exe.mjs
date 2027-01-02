/**
 * Single-command Windows .exe / macOS .dmg / Linux AppImage packager for 《幸福里 404》.
 *
 * Usage:
 *   node scripts/build-exe.mjs                         (builds Windows NSIS Setup.exe installer)
 *   node scripts/build-exe.mjs --with-ue5 <dir>        (bundles local UE 5.9 Shipping runtime into resources/ue5)
 *   node scripts/build-exe.mjs --mac                   (builds macOS .dmg)
 *   node scripts/build-exe.mjs --linux                 (builds Linux .AppImage)
 *   node scripts/build-exe.mjs --stage-only            (prepares desktop/app & desktop/build without launching electron-builder)
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(ROOT, 'desktop');
const DIST_DIR = path.join(ROOT, 'dist');
const BUILD_DIR = path.join(ROOT, 'build');
const DESKTOP_APP_DIR = path.join(DESKTOP_DIR, 'app');
const DESKTOP_BUILD_DIR = path.join(DESKTOP_DIR, 'build');
const DESKTOP_UE5_BUNDLED_DIR = path.join(DESKTOP_DIR, 'ue5-bundled');
const RELEASE_DIR = path.join(ROOT, 'release');

const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const stageOnly = args.has('--stage-only');

function parseWithUe5Dir(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--with-ue5') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('--with-ue5 requires a directory path containing Xingfuli404.exe or Xingfuli404Demo.exe');
      }
      return path.resolve(next);
    }
    if (token.startsWith('--with-ue5=')) {
      const val = token.slice('--with-ue5='.length).trim();
      if (!val) {
        throw new Error('--with-ue5=<dir> requires a non-empty directory path');
      }
      return path.resolve(val);
    }
  }
  return '';
}

const withUe5Dir = parseWithUe5Dir(rawArgs);

function run(cmd, cwd = ROOT) {
  console.log(`\n[build-exe] > ${cmd} (cwd: ${path.relative(ROOT, cwd) || '.'})`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

// 0. Keep desktop/package.json version synced with root package.json
const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const desktopPkgPath = path.join(DESKTOP_DIR, 'package.json');
const desktopPkg = JSON.parse(fs.readFileSync(desktopPkgPath, 'utf8'));
if (rootPkg.version && desktopPkg.version !== rootPkg.version) {
  desktopPkg.version = rootPkg.version;
  fs.writeFileSync(desktopPkgPath, `${JSON.stringify(desktopPkg, null, 2)}\n`, 'utf8');
  console.log(`[build-exe] Synced desktop/package.json version -> ${rootPkg.version}`);
}

// 1. Ensure 1999 app icons (.ico + PNGs) are up to date
run('node scripts/generate-app-icons.mjs');

// 2. Build Vite production bundle
run('npm run build');

if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  throw new Error('Vite build did not produce dist/index.html');
}

// 3. Stage clean offline bundle + ONLY app icons inside desktop/
//    (Never copy temp Blender .blend/.log files from build/ into desktop/build/)
fs.rmSync(DESKTOP_APP_DIR, { recursive: true, force: true });
fs.cpSync(DIST_DIR, DESKTOP_APP_DIR, { recursive: true });

fs.rmSync(DESKTOP_BUILD_DIR, { recursive: true, force: true });
fs.mkdirSync(DESKTOP_BUILD_DIR, { recursive: true });
for (const iconFile of ['icon.ico', 'icon.png', 'icon.icns']) {
  const srcIcon = path.join(BUILD_DIR, iconFile);
  if (fs.existsSync(srcIcon)) {
    fs.copyFileSync(srcIcon, path.join(DESKTOP_BUILD_DIR, iconFile));
  }
}

console.log('[build-exe] Staged dist/ and app icons into desktop/ successfully.');

// 3.5 Optional offline UE 5.9 runtime bundling (--with-ue5 <dir>, off by default for fast CI builds)
fs.rmSync(DESKTOP_UE5_BUNDLED_DIR, { recursive: true, force: true });
if (withUe5Dir) {
  let sourceUe5Dir = withUe5Dir;
  const exeCandidates = ['Xingfuli404.exe', 'Xingfuli404Demo.exe'];
  const findExeIn = (dir) => exeCandidates.find((name) => fs.existsSync(path.join(dir, name))) || '';
  let matchedExeName = findExeIn(sourceUe5Dir);
  if (!matchedExeName) {
    const nestedDir = path.join(sourceUe5Dir, 'Windows');
    matchedExeName = findExeIn(nestedDir);
    if (matchedExeName) {
      sourceUe5Dir = nestedDir;
    }
  }
  if (!matchedExeName) {
    throw new Error(`--with-ue5 directory does not contain Xingfuli404.exe or Xingfuli404Demo.exe: ${withUe5Dir}`);
  }
  fs.cpSync(sourceUe5Dir, DESKTOP_UE5_BUNDLED_DIR, { recursive: true });

  const bundledMetaPath = path.join(DESKTOP_UE5_BUNDLED_DIR, 'installed.json');
  if (!fs.existsSync(bundledMetaPath)) {
    let manifest = null;
    for (const candidate of [
      path.join(sourceUe5Dir, 'ue5-runtime.json'),
      path.join(sourceUe5Dir, '..', 'ue5-runtime.json'),
      path.join(sourceUe5Dir, '..', '..', 'ue5-runtime.json'),
    ]) {
      if (fs.existsSync(candidate)) {
        try {
          manifest = JSON.parse(fs.readFileSync(candidate, 'utf8'));
          break;
        } catch {
          /* ignore malformed optional manifest */
        }
      }
    }
    fs.writeFileSync(
      bundledMetaPath,
      `${JSON.stringify(
        {
          schemaVersion: 1,
          version: (manifest && manifest.version) || rootPkg.version || '3.4.0',
          engineVersion: (manifest && manifest.engineVersion) || '5.9',
          exeRelPath: matchedExeName,
          notes: (manifest && manifest.notes) || '',
          bundledAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
  }
  console.log(`[build-exe] Staged offline UE 5.9 runtime from ${sourceUe5Dir} -> desktop/ue5-bundled`);
}

if (stageOnly) {
  console.log('[build-exe] --stage-only completed.');
  process.exit(0);
}

// 4. Install Electron & electron-builder inside desktop/ if not yet installed
//    有锁文件时用 npm ci，保证本地打包与 CI 使用完全相同的依赖版本。
if (!fs.existsSync(path.join(DESKTOP_DIR, 'node_modules', 'electron-builder'))) {
  const hasLock = fs.existsSync(path.join(DESKTOP_DIR, 'package-lock.json'));
  run(hasLock ? 'npm ci' : 'npm install', DESKTOP_DIR);
}

// 5. Run electron-builder for target platform (Windows builds official NSIS Setup.exe installer)
let scriptName = 'pack:win';
if (args.has('--mac')) scriptName = 'pack:mac';
else if (args.has('--linux')) scriptName = 'pack:linux';

try {
  run(`npm run ${scriptName}`, DESKTOP_DIR);
} finally {
  if (withUe5Dir) {
    fs.rmSync(DESKTOP_UE5_BUNDLED_DIR, { recursive: true, force: true });
  }
}

if (fs.existsSync(RELEASE_DIR)) {
  const outputs = fs.readdirSync(RELEASE_DIR).filter((f) => /\.(exe|dmg|AppImage)$/i.test(f));
  console.log('\n[build-exe] Finished! Distributable game software ready in release/:');
  for (const file of outputs) {
    console.log(`  -> release/${file}`);
  }
}
