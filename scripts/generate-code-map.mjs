/**
 * Auto-generates `docs/CODEBASE_MAP.md` so any AI agent model can jump straight
 * to the right file and exact line range without blind repo searches or full reads.
 *
 * Usage:
 *   npm run codemap
 *   node scripts/generate-code-map.mjs
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUTPUT_PATH = path.join(ROOT, 'docs', 'CODEBASE_MAP.md');

const MEGA_FILE_THRESHOLD = 600;

function walk(dir, filterFn, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'app' || entry.name === 'build') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, filterFn, out);
    } else if (entry.isFile() && filterFn(full, entry.name)) {
      out.push(full);
    }
  }
  return out.sort();
}

function rel(filePath) {
  return path.relative(ROOT, filePath).replace(/\\/g, '/');
}

function getDept(relPath) {
  if (relPath === 'src/App.tsx' || relPath === 'src/components/CorridorPreview.tsx' || relPath === 'src/components/corridorPreviewTypes.ts') {
    return '0-总控';
  }
  if (relPath.startsWith('src/data/')) return '1-策划叙事';
  if (
    relPath.startsWith('src/scene/') ||
    relPath === 'src/components/Corridor3DScene.tsx' ||
    /\/(postProcessEngine|sceneWarmupEngine|cameraLookEngine|flashlightDustEngine|environmentDynamics|coverRenderer|noiseTexture)\.ts$/.test(relPath)
  ) {
    return '3-3D场景';
  }
  if (
    relPath.startsWith('src/components/hud/') ||
    relPath.startsWith('src/components/') ||
    relPath.startsWith('src/audio/') ||
    relPath === 'src/index.css' ||
    relPath === 'src/utils/footstepEngine.ts' ||
    relPath === 'src/utils/titleMenuNav.ts'
  ) {
    return '4-UI音频';
  }
  if (relPath.startsWith('src/utils/') || relPath.startsWith('src/hooks/')) return '2-核心引擎';
  if (relPath.startsWith('desktop/') || relPath.startsWith('scripts/')) return '5-QA发行';
  return '0-通用';
}

function extractModuleSummary(lines) {
  let inDoc = false;
  for (let i = 0; i < Math.min(25, lines.length); i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('/**')) {
      inDoc = true;
      continue;
    }
    if (inDoc) {
      if (trimmed.startsWith('*/')) break;
      const body = trimmed.replace(/^\*\s?/, '').trim();
      if (!body || body.startsWith('@module') || body.startsWith('@license') || body.startsWith('SPDX-') || body.startsWith('---') || body.startsWith('export ')) continue;
      return body.length > 78 ? `${body.slice(0, 75)}...` : body;
    }
    if (trimmed && !trimmed.startsWith('//') && !trimmed.startsWith('import ')) break;
  }
  return '';
}

function extractExports(lines) {
  const symbols = [];
  const re = /^export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|interface|type|enum)\s+([A-Za-z0-9_]+)/;
  const cjsRe = /^(?:exports\.([A-Za-z0-9_]+)\s*=|function\s+([A-Za-z0-9_]+)\s*\()/;
  for (const line of lines) {
    const m = line.match(re);
    if (m && !symbols.includes(m[1])) {
      symbols.push(m[1]);
      if (symbols.length >= 6) break;
      continue;
    }
    const cm = line.match(cjsRe);
    const name = cm?.[1] ?? cm?.[2];
    if (name && !symbols.includes(name)) {
      symbols.push(name);
      if (symbols.length >= 6) break;
    }
  }
  return symbols;
}

function extractSections(lines, relPath) {
  const sections = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    const banner = line.match(/^\s*\/\/\s*[=-]{4,}\s*(.+?)\s*[=-]{0,}$/);
    if (banner) {
      const title = banner[1].replace(/[=-]+$/g, '').trim();
      if (title.length >= 3 && title.length <= 90) {
        sections.push({ line: lineNo, title });
      }
      continue;
    }
    if (relPath.endsWith('ambientAudio.ts')) {
      const m = line.match(/^\s*public\s+([a-zA-Z0-9_]+)\s*\(/);
      if (m) sections.push({ line: lineNo, title: `public ${m[1]}()` });
      continue;
    }
    if (!relPath.endsWith('.tsx')) {
      const expFn = line.match(/^export\s+(?:async\s+)?function\s+([A-Za-z0-9_]+)/);
      if (expFn) {
        sections.push({ line: lineNo, title: `export function ${expFn[1]}()` });
      }
    }
  }
  return sections;
}

function inspectFile(absPath, testSet) {
  const relPath = rel(absPath);
  const raw = fs.readFileSync(absPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const baseNoExt = relPath.replace(/\.(ts|tsx|cjs|mjs)$/, '');
  const hasTest =
    testSet.has(`${baseNoExt}.test.ts`) ||
    testSet.has(`${baseNoExt}.test.cjs`) ||
    testSet.has(`${baseNoExt}.smoke.cjs`);
  return {
    relPath,
    dept: getDept(relPath),
    lineCount: lines.length,
    summary: extractModuleSummary(lines),
    exports: extractExports(lines),
    sections: lines.length >= MEGA_FILE_THRESHOLD ? extractSections(lines, relPath) : [],
    hasTest,
  };
}

function renderTable(title, files) {
  if (files.length === 0) return '';
  const rows = [
    `## ${title}`,
    '',
    '| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |',
    '| :--- | :---: | ---: | :---: | :--- |',
  ];
  for (const f of files) {
    const desc = f.summary
      ? f.summary.replace(/\|/g, '\\|')
      : f.exports.length > 0
        ? f.exports.map((s) => `\`${s}\``).join(', ')
        : '—';
    rows.push(
      `| \`${f.relPath}\` | ${f.dept} | ${f.lineCount} | ${f.hasTest ? '✅' : '—'} | ${desc} |`
    );
  }
  rows.push('');
  return rows.join('\n');
}

const srcFiles = walk(path.join(ROOT, 'src'), (_full, name) => /\.(ts|tsx)$/.test(name));
const desktopFiles = walk(path.join(ROOT, 'desktop'), (_full, name) => /\.(cjs|mjs|json)$/.test(name) && name !== 'package-lock.json');
const scriptFiles = walk(path.join(ROOT, 'scripts'), (_full, name) => /\.(mjs|cjs)$/.test(name));

const testSet = new Set(
  [...srcFiles, ...desktopFiles]
    .map(rel)
    .filter((p) => /\.(test|smoke)\.(ts|cjs)$/.test(p))
);

const nonTestSrc = srcFiles.filter((p) => !p.endsWith('.test.ts')).map((p) => inspectFile(p, testSet));
const nonTestDesktop = desktopFiles
  .filter((p) => !/\.(test|smoke)\.cjs$/.test(p) && !p.endsWith('.json'))
  .map((p) => inspectFile(p, testSet));
const nonTestScripts = scriptFiles.map((p) => inspectFile(p, testSet));

const groups = [
  ['入口与总控层 (`src/App.tsx`, `CorridorPreview`)', nonTestSrc.filter((f) => ['src/main.tsx', 'src/App.tsx', 'src/components/CorridorPreview.tsx', 'src/components/corridorPreviewTypes.ts'].includes(f.relPath))],
  ['策划与静态数据层 (`src/data/`)', nonTestSrc.filter((f) => f.relPath.startsWith('src/data/'))],
  ['纯函数核心引擎与状态层 (`src/utils/`, `src/hooks/`)', nonTestSrc.filter((f) => f.relPath.startsWith('src/utils/') || f.relPath.startsWith('src/hooks/'))],
  ['3D 渲染与场景资产层 (`src/scene/`, `Corridor3DScene`)', nonTestSrc.filter((f) => f.relPath.startsWith('src/scene/') || f.relPath === 'src/components/Corridor3DScene.tsx')],
  ['HUD 与弹窗 / 过场 UI 层 (`src/components/`)', nonTestSrc.filter((f) => f.relPath.startsWith('src/components/') && !['src/components/CorridorPreview.tsx', 'src/components/corridorPreviewTypes.ts', 'src/components/Corridor3DScene.tsx'].includes(f.relPath))],
  ['音频合成层 (`src/audio/`)', nonTestSrc.filter((f) => f.relPath.startsWith('src/audio/'))],
  ['Electron 桌面端与自动更新 (`desktop/`)', nonTestDesktop],
  ['自动化验收与构建脚本 (`scripts/`)', nonTestScripts],
];

const megaFiles = [...nonTestSrc, ...nonTestDesktop]
  .filter((f) => f.lineCount >= MEGA_FILE_THRESHOLD && f.sections.length > 0)
  .sort((a, b) => b.lineCount - a.lineCount);

const megaMd = [
  `## 超大文件分区行号索引（≥ ${MEGA_FILE_THRESHOLD} 行）`,
  '',
  '> **省 Token 使用法**：修改以下大文件前，先从本节定位精确行号区间，再用 `read_file` 只读目标区间，切勿整文件通读。',
  '',
];

for (const f of megaFiles) {
  megaMd.push(`### \`${f.relPath}\` (${f.lineCount} 行 · ${f.dept})`);
  megaMd.push('');
  megaMd.push('| 起始行 | 分区 / 关键函数 |');
  megaMd.push('| ---: | :--- |');
  for (const s of f.sections.slice(0, 45)) {
    megaMd.push(`| L${s.line} | ${s.title.replace(/\|/g, '\\|')} |`);
  }
  megaMd.push('');
}

const out = [
  '# 代码仓地图与大文件行号索引（CODEBASE MAP）',
  '',
  '> 由 `npm run codemap`（`scripts/generate-code-map.mjs`）自动扫描生成。重大结构改动后请重新运行一次以同步精确行号。',
  `> 当前统计：业务源码 **${nonTestSrc.length}** 份 · 桌面端脚本 **${nonTestDesktop.length}** 份 · 自动化脚本 **${nonTestScripts.length}** 份 · 自动化测试 **${testSet.size}** 份。`,
  '',
  ...groups.map(([title, list]) => renderTable(title, list)),
  ...megaMd,
].join('\n');

fs.writeFileSync(OUTPUT_PATH, out, 'utf8');
console.log(`[codemap] Generated ${rel(OUTPUT_PATH)} (${out.split('\n').length} lines, ${megaFiles.length} mega-file maps)`);
