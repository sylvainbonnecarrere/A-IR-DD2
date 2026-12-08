#!/usr/bin/env node
/**
 * guard-agent-turn-isolation — gate CI US-J10-02 (J10-RUNTIME Phase 1) :
 * isolation du package partagé `AgentTurnStateMachine` (RAPPORT-ARC-1 §3.3-A,
 * §15 arbitrage 8, critère ARC-1 #23).
 *
 * Trois contrôles :
 *   1. PARITÉ DU MIROIR — chaque fichier non-test de `backend/src/domain/agentTurn/`
 *      a un homologue BYTE-À-BYTE identique dans `types/agentTurn/` (et
 *      réciproquement) : les fixtures communes sont rejouées à l'identique des
 *      deux côtés ;
 *   2. PURETÉ DU PACKAGE — aucun import Node (`node:*`, `require(...)`, `process.`)
 *      ni DOM (`window`, `document`, `fetch(`, `localStorage`, ...) dans
 *      `backend/src/domain/agentTurn/` et `types/agentTurn/` (commentaires exclus) ;
 *   3. ANTI-IMPORT-CROISÉ — aucun fichier front (hors `backend/`, node_modules,
 *      dist, Guides, scripts) n'importe `backend/...` ; aucun fichier de
 *      `backend/src` ne résout hors de `backend/` (composants React, services
 *      front, etc.).
 *
 * Usage :
 *   node scripts/ci/guard-agent-turn-isolation.mjs                # scan -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-agent-turn-isolation.mjs --root .       # racine explicite
 *   node scripts/ci/guard-agent-turn-isolation.mjs --self-test    # dérives contrôlées -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = violation détectée (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const BACKEND_PKG = path.join('backend', 'src', 'domain', 'agentTurn');
const FRONT_PKG = path.join('types', 'agentTurn');

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'coverage',
  'test-results',
  'playwright-report',
  'backend',
  'Guides',
  'scripts',
  'screenshots',
  '.vibe',
]);
const SCANNED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

const IMPORT_SPEC_RE = /(?:import|export)[^'";]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]/g;

const FORBIDDEN_PATTERNS = [
  { name: 'node:*', re: /['"]node:[^'"]+['"]/ },
  { name: 'require(...)', re: /\brequire\s*\(/ },
  { name: 'process.', re: /\bprocess\s*\./ },
  { name: 'window', re: /\bwindow\b/ },
  { name: 'document', re: /\bdocument\b/ },
  { name: 'fetch(', re: /\bfetch\s*\(/ },
  { name: 'localStorage', re: /\blocalStorage\b/ },
  { name: 'sessionStorage', re: /\bsessionStorage\b/ },
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
];

function walkFiles(dir, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      if (!IGNORED_DIRS.has(entry)) walkFiles(full, acc);
    } else if (SCANNED_EXTENSIONS.has(path.extname(entry))) {
      acc.push(full);
    }
  }
  return acc;
}

function listPackageFiles(root, pkgRel) {
  const dir = path.join(root, pkgRel);
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.endsWith('.ts') && entry !== '__tests__' && !entry.includes('.test.') && !entry.includes('.spec.'))
    .filter((entry) => statSync(path.join(dir, entry)).isFile())
    .sort();
}

function stripComments(content) {
  return content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function importSpecifiers(content) {
  const specs = [];
  let match;
  IMPORT_SPEC_RE.lastIndex = 0;
  while ((match = IMPORT_SPEC_RE.exec(content)) !== null) {
    specs.push(match[1] ?? match[2] ?? match[3]);
  }
  return specs;
}

function checkMirrorParity(root, hits) {
  const backFiles = listPackageFiles(root, BACKEND_PKG);
  const frontFiles = listPackageFiles(root, FRONT_PKG);
  for (const name of backFiles) {
    if (!frontFiles.includes(name)) {
      hits.push({ control: 'mirror', file: path.join(BACKEND_PKG, name), detail: `absent du miroir front ${path.join(FRONT_PKG, name)}` });
      continue;
    }
    const backContent = readFileSync(path.join(root, BACKEND_PKG, name), 'utf8');
    const frontContent = readFileSync(path.join(root, FRONT_PKG, name), 'utf8');
    if (backContent !== frontContent) {
      hits.push({
        control: 'mirror',
        file: path.join(BACKEND_PKG, name),
        detail: `contenu divergent du miroir front ${path.join(FRONT_PKG, name)} (byte-à-byte requis)`,
      });
    }
  }
  for (const name of frontFiles) {
    if (!backFiles.includes(name)) {
      hits.push({
        control: 'mirror',
        file: path.join(FRONT_PKG, name),
        detail: `fichier front sans homologue back ${path.join(BACKEND_PKG, name)}`,
      });
    }
  }
}

function checkPurity(root, hits) {
  for (const pkgRel of [BACKEND_PKG, FRONT_PKG]) {
    for (const name of listPackageFiles(root, pkgRel)) {
      const file = path.join(root, pkgRel, name);
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const { name: patternName, re } of FORBIDDEN_PATTERNS) {
        re.lastIndex = 0;
        if (re.test(code)) {
          hits.push({
            control: 'purity',
            file: path.join(pkgRel, name),
            detail: `token interdit '${patternName}' dans le package partagé (zéro dépendance DOM/Node)`,
          });
        }
      }
    }
  }
}

function checkCrossImports(root, hits) {
  const backendSrc = path.join(root, 'backend', 'src');
  const backendRoot = path.join(root, 'backend');
  for (const file of walkFiles(root)) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const content = readFileSync(file, 'utf8');
    for (const spec of importSpecifiers(content)) {
      if (spec.startsWith('.') || spec.startsWith('/')) {
        if (rel.startsWith('backend/')) continue;
        const resolved = path.resolve(path.dirname(file), spec);
        if (resolved.split(path.sep).join('/').includes('/backend/') || resolved.startsWith(backendRoot + path.sep)) {
          hits.push({ control: 'cross-import', file: rel, detail: `import front interdit vers backend : '${spec}' (ARC-1 arbitrage 8)` });
        }
      } else if (!rel.startsWith('backend/') && /(^|\/)backend(\/|$)/.test(spec)) {
        hits.push({ control: 'cross-import', file: rel, detail: `import front interdit vers backend : '${spec}' (ARC-1 arbitrage 8)` });
      }
    }
  }
  if (!statSync(backendSrc, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const file of walkFiles(backendSrc)) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const content = readFileSync(file, 'utf8');
    for (const spec of importSpecifiers(content)) {
      if (!spec.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), spec);
      if (!resolved.startsWith(backendRoot + path.sep) && resolved !== backendRoot) {
        hits.push({ control: 'cross-import', file: rel, detail: `import back hors de backend/ interdit : '${spec}' (ARC-1 arbitrage 8)` });
      }
    }
  }
}

function scanRoot(root) {
  const hits = [];
  checkMirrorParity(root, hits);
  checkPurity(root, hits);
  checkCrossImports(root, hits);
  return hits;
}

function runSelfTest() {
  const tmp = mkdtempSync(path.join(tmpdir(), 'guard-agent-turn-isolation-'));
  try {
    const backPkg = path.join(tmp, BACKEND_PKG);
    const frontPkg = path.join(tmp, FRONT_PKG);
    const backSrc = path.join(tmp, 'backend', 'src');
    mkdirSync(backPkg, { recursive: true });
    mkdirSync(frontPkg, { recursive: true });
    mkdirSync(path.join(tmp, 'components'), { recursive: true });
    mkdirSync(path.join(tmp, 'backend', 'src', 'services'), { recursive: true });
    // Paire OK byte-à-byte.
    writeFileSync(path.join(backPkg, 'ok.ts'), 'export const A = 1;\n');
    writeFileSync(path.join(frontPkg, 'ok.ts'), 'export const A = 1;\n');
    // Dérive de miroir.
    writeFileSync(path.join(backPkg, 'drift.ts'), 'export const B = 2;\n');
    writeFileSync(path.join(frontPkg, 'drift.ts'), 'export const B = 3;\n');
    // Fuite DOM/Node dans le package.
    writeFileSync(path.join(frontPkg, 'impure.ts'), 'export const C = process.env.HOME;\n');
    // Import croisé front -> backend.
    writeFileSync(
      path.join(tmp, 'components', 'Bad.tsx'),
      "import { A } from '../../backend/src/domain/agentTurn/ok';\nexport const Bad = A;\n",
    );
    // Import croisé back -> front.
    writeFileSync(path.join(backSrc, 'services', 'bad.ts'), "import { Bad } from '../../../components/Bad';\nexport const bad = Bad;\n");
    const hits = scanRoot(tmp);
    const controls = new Set(hits.map((h) => h.control));
    const hasMirror = hits.some((h) => h.control === 'mirror' && h.file.includes('drift.ts'));
    const hasPurity = hits.some((h) => h.control === 'purity' && h.file.includes('impure.ts'));
    const hasFrontCross = hits.some((h) => h.control === 'cross-import' && h.file === 'components/Bad.tsx');
    const hasBackCross = hits.some(
      (h) => h.control === 'cross-import' && h.file === path.join('backend', 'src', 'services', 'bad.ts').split(path.sep).join('/'),
    );
    if (controls.size === 3 && hasMirror && hasPurity && hasFrontCross && hasBackCross && !hits.some((h) => h.file.includes('ok.ts'))) {
      console.log(
        `[guard-agent-turn-isolation] SELF-TEST OK: dérives contrôlées détectées (${hits.length} hits: ${[...controls].join(', ')}) -> exit 1 attendu`,
      );
      process.exit(1);
    }
    console.error(`[guard-agent-turn-isolation] SELF-TEST FAILED: hits=${JSON.stringify(hits)}`);
    process.exit(2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) runSelfTest();
  const rootFlagIndex = args.indexOf('--root');
  const root = rootFlagIndex >= 0 ? path.resolve(args[rootFlagIndex + 1]) : path.resolve(process.cwd());
  const hits = scanRoot(root);
  if (hits.length > 0) {
    console.error(`[guard-agent-turn-isolation] FAIL: ${hits.length} violation(s) :`);
    for (const hit of hits) console.error(`  - [${hit.control}] ${hit.file}: ${hit.detail}`);
    console.error(
      '[guard-agent-turn-isolation] US-J10-02 (ARC-1 §3.3-A / §15 arbitrage 8 / #23) : miroir byte-à-byte backend/src/domain/agentTurn <-> types/agentTurn, package pur (zéro DOM/Node), aucun import croisé front<->back.',
    );
    process.exit(1);
  }
  console.log(
    '[guard-agent-turn-isolation] PASS: miroir agentTurn byte-à-byte, package pur (zéro dépendance DOM/Node), aucun import croisé front<->back.',
  );
  process.exit(0);
}

main();
