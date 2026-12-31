#!/usr/bin/env node
/**
 * Auto-generates docs/CODEBASE_MAP.md for 《幸福里 404：夜间抄表守则》
 * (UE 5.9 Official Edition + Electron Desktop Launcher).
 *
 * Zero external dependencies. Run via:
 *   npm run codemap
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_FILE = path.join(ROOT, 'docs', 'CODEBASE_MAP.md');

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '__pycache__' ||
      entry.name === 'app' ||
      entry.name === 'build' ||
      entry.name === 'ue5-bundled'
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (entry.isFile() && predicate(full, entry.name)) {
      out.push(full);
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function relPath(absPath) {
  return path.relative(ROOT, absPath).replace(/\\/g, '/');
}

function countLines(text) {
  if (!text) return 0;
  return text.split(/\r?\n/).length;
}

function extractSummary(filePath, text) {
  const ext = path.extname(filePath).toLowerCase();
  const lines = text.split(/\r?\n/);

  if (ext === '.py') {
    const docMatch = text.match(/^(?:#!.*\r?\n)?(?:#.*\r?\n)*\s*(?:"""|''')([\s\S]*?)(?:"""|''')/);
    if (docMatch) {
      const firstLine = docMatch[1]
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && !/^[-=]{3,}$/.test(l));
      if (firstLine) return firstLine.slice(0, 88);
    }
    const defs = [...text.matchAll(/^def\s+([a-zA-Z0-9_]+)\s*\(/gm)]
      .map((m) => m[1])
      .filter((name) => !name.startsWith('_'))
      .slice(0, 5);
    return defs.length > 0 ? defs.map((d) => `\`${d}\``).join(', ') : '—';
  }

  if (ext === '.ps1') {
    const synMatch = text.match(/\.SYNOPSIS\s*\r?\n\s*(.+)/);
    if (synMatch) return synMatch[1].trim().slice(0, 88);
    return 'PowerShell 5.1 自动化脚本';
  }

  if (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    const blockMatch = text.match(/^(?:#!.*\r?\n)?(?:'use strict';\s*\r?\n)?\s*\/\*\*([\s\S]*?)\*\//);
    if (blockMatch) {
      const firstLine = blockMatch[1]
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*\*\s?/, '').trim())
        .find((l) => l && !/^[-=]{3,}$/.test(l) && !l.startsWith('@'));
      if (firstLine) return firstLine.slice(0, 88);
    }
    const exportsList = [
      ...text.matchAll(/export\s+(?:async\s+)?(?:function|const|class|type|interface)\s+([A-Za-z0-9_]+)/g),
    ]
      .map((m) => m[1])
      .slice(0, 5);
    if (exportsList.length > 0) {
      return exportsList.map((name) => `\`${name}\``).join(', ');
    }
    const firstComment = lines.find((l) => l.trim().startsWith('//'));
    if (firstComment) return firstComment.replace(/^\s*\/\/\s*/, '').trim().slice(0, 88);
  }

  return '—';
}

function escapeCell(text) {
  return String(text || '—').replace(/\|/g, '\\|');
}

function findHasTest(filePath, allTestRelPaths) {
  const rel = relPath(filePath);
  const ext = path.extname(rel);
  const stem = rel.slice(0, -ext.length);
  return (
    allTestRelPaths.has(`${stem}.test${ext}`) ||
    allTestRelPaths.has(`${stem}.smoke${ext}`)
  );
}

function renderTable(files, allTestRelPaths) {
  if (files.length === 0) return '_（无）_\n';
  const rows = [
    '| 文件 | 行数 | 测试 | 主要导出 / 职责 |',
    '| :--- | ---: | :---: | :--- |',
  ];
  for (const abs of files) {
    const text = fs.readFileSync(abs, 'utf8');
    const rel = relPath(abs);
    const lines = countLines(text);
    const tested = findHasTest(abs, allTestRelPaths) ? '✅' : '—';
    const summary = escapeCell(extractSummary(abs, text));
    rows.push(`| \`${rel}\` | ${lines} | ${tested} | ${summary} |`);
  }
  return `${rows.join('\n')}\n`;
}

function extractLargeFileSections(absPath) {
  const text = fs.readFileSync(absPath, 'utf8');
  const lines = text.split(/\r?\n/);
  const anchors = [];
  const ext = path.extname(absPath).toLowerCase();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (ext === '.py') {
      const m = line.match(/^def\s+([a-zA-Z][a-zA-Z0-9_]*)\s*\(/);
      if (m && !m[1].startsWith('_')) {
        anchors.push({ line: i + 1, label: `def ${m[1]}()` });
      }
    } else if (ext === '.cjs' || ext === '.ts' || ext === '.tsx') {
      const m = line.match(/^(?:async\s+)?function\s+([a-zA-Z][a-zA-Z0-9_]*)\s*\(/);
      if (m) {
        anchors.push({ line: i + 1, label: `${m[1]}()` });
      }
    }
  }
  return { totalLines: lines.length, anchors };
}

const srcFiles = walkFiles(
  path.join(ROOT, 'src'),
  (_full, name) => /\.(ts|tsx|css)$/.test(name) && !/\.test\.ts$/.test(name),
);
const srcTests = walkFiles(
  path.join(ROOT, 'src'),
  (_full, name) => /\.test\.ts$/.test(name),
);

const desktopFiles = walkFiles(
  path.join(ROOT, 'desktop'),
  (_full, name) =>
    /\.(cjs|json|nsh)$/.test(name) &&
    name !== 'package-lock.json' &&
    !/\.(test|smoke)\.cjs$/.test(name),
);
const desktopTests = walkFiles(
  path.join(ROOT, 'desktop'),
  (_full, name) => /\.(test|smoke)\.cjs$/.test(name),
);

const rootScripts = walkFiles(
  path.join(ROOT, 'scripts'),
  (_full, name) => /\.(mjs|cjs|js|ps1)$/.test(name),
);

const ue5RootScripts = walkFiles(
  path.join(ROOT, 'ue5-demo'),
  (full, name) =>
    path.dirname(full) === path.join(ROOT, 'ue5-demo') &&
    (/\.(ps1|uproject)$/.test(name)),
);
const ue5ConfigFiles = walkFiles(
  path.join(ROOT, 'ue5-demo', 'Config'),
  (_full, name) => /\.ini$/i.test(name),
);
const ue5PyScripts = walkFiles(
  path.join(ROOT, 'ue5-demo', 'scripts'),
  (_full, name) => /\.(py|mjs|ps1)$/.test(name) && !name.startsWith('_probe_'),
);

const allTestSet = new Set([...srcTests, ...desktopTests].map(relPath));

const largeTargets = [
  ...desktopFiles,
  ...ue5PyScripts,
]
  .filter((abs) => countLines(fs.readFileSync(abs, 'utf8')) >= 800)
  .sort((a, b) => relPath(a).localeCompare(relPath(b)));

const sections = [
  '# 代码仓地图与大文件行号索引（CODEBASE MAP）',
  '',
  '> 由 `npm run codemap`（`scripts/generate-code-map.mjs`）自动扫描生成。重大结构改动后请重新运行以同步精确行号。',
  `> 当前统计：启动器前端 **${srcFiles.length}** 份 · Electron 桌面端 **${desktopFiles.length}** 份 · 根仓脚本 **${rootScripts.length}** 份 · UE 5.9 脚本/配置 **${ue5RootScripts.length + ue5ConfigFiles.length + ue5PyScripts.length}** 份 · 自动化测试 **${allTestSet.size}** 份。`,
  '',
  '## 1. 启动器前端与下载着陆页 (`src/`)',
  '',
  renderTable(srcFiles, allTestSet).trimEnd(),
  '',
  '## 2. Electron 桌面端与自动更新 (`desktop/`)',
  '',
  renderTable(desktopFiles, allTestSet).trimEnd(),
  '',
  '## 3. 根仓构建 / 发布 / 测试脚本 (`scripts/`)',
  '',
  renderTable(rootScripts, allTestSet).trimEnd(),
  '',
  '## 4. UE 5.9 工程入口与配置 (`ue5-demo/`)',
  '',
  renderTable([...ue5RootScripts, ...ue5ConfigFiles], allTestSet).trimEnd(),
  '',
  '## 5. UE 5.9 无头构建与关卡管线 (`ue5-demo/scripts/`)',
  '',
  renderTable(ue5PyScripts, allTestSet).trimEnd(),
  '',
  '## 6. 自动化测试清单 (`src/**/*.test.ts`, `desktop/*.test|smoke.cjs`)',
  '',
  renderTable([...srcTests, ...desktopTests], new Set()).trimEnd(),
  '',
  '## 7. 超大文件函数行号索引（≥ 800 行）',
  '',
];

for (const abs of largeTargets) {
  const { totalLines, anchors } = extractLargeFileSections(abs);
  sections.push(`### \`${relPath(abs)}\`（${totalLines} 行）`);
  sections.push('');
  if (anchors.length === 0) {
    sections.push('_（无顶层公开函数锚点）_');
  } else {
    const preview = anchors.slice(0, 45);
    sections.push(preview.map((a) => `- \`L${a.line}\` ${a.label}`).join('\n'));
    if (anchors.length > preview.length) {
      sections.push(`- _…其余 ${anchors.length - preview.length} 个函数请按文件名检索_`);
    }
  }
  sections.push('');
}

const markdown = `${sections.join('\n').trimEnd()}\n`;
fs.writeFileSync(OUT_FILE, markdown, 'utf8');
console.log(
  `[codemap] Wrote ${relPath(OUT_FILE)} (${countLines(markdown)} lines, ${srcFiles.length} src, ${desktopFiles.length} desktop, ${rootScripts.length} scripts, ${ue5PyScripts.length} ue5 scripts, ${allTestSet.size} tests).`,
);
