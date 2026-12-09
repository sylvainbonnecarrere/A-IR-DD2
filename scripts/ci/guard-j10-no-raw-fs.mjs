#!/usr/bin/env node
/**
 * guard-j10-no-raw-fs — US-J10-18 (insight-05, US-J10-04) : tout accès `fs.*` dans
 * `backend/src/services/j10/` est INTERDIT hors de `runWorkspace.ts` (le résolveur unique
 * `resolveRunArtifactPath`). Les handlers d'effets (LLM/outils/sandbox) doivent écrire
 * UNIQUEMENT via `RunWorkspace` — un `fs.*` direct = bug d'architecture (chemin non
 * confiné). Les tests (`__tests__/`) sont exclus (mkdtemp de bac à sable).
 *
 * Usage :
 *   node scripts/ci/guard-j10-no-raw-fs.mjs              # scan du repo (exit 1 si violation)
 *   node scripts/ci/guard-j10-no-raw-fs.mjs --self-test  # dérive contrôlée -> exit 1 attendu
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const J10_DIR = 'backend/src/services/j10';
const EXEMPT_FILE = 'runWorkspace.ts';
const FS_IMPORT_RE = /(?:from\s+['"](?:node:)?fs(?:\/promises)?['"]|require\(\s*['"](?:node:)?fs(?:\/promises)?['"]\s*\))/;
const FS_CALL_RE =
  /\b(?:fs|fsPromises|promises)\s*\.\s*(?:readFile|writeFile|appendFile|mkdir|rm|rmdir|unlink|rename|copyFile|lstat|stat|readdir|access|mkdtemp|createReadStream|createWriteStream)\s*\(/;

function listTsFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue;
      listTsFiles(full, acc);
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      acc.push(full);
    }
  }
  return acc;
}

/** Retourne la liste des violations (fichier + ligne) dans rootDir/J10_DIR. */
export function scanJ10NoRawFs(rootDir) {
  const base = path.join(rootDir, J10_DIR);
  const violations = [];
  for (const file of listTsFiles(base)) {
    if (path.basename(file) === EXEMPT_FILE) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (FS_IMPORT_RE.test(line) || FS_CALL_RE.test(line)) {
        violations.push(`${path.relative(rootDir, file)}:${i + 1}`);
      }
    });
  }
  return violations;
}

function main() {
  if (process.argv.includes('--self-test')) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-j10-no-raw-fs-'));
    try {
      const svc = path.join(tmp, J10_DIR, 'handlers');
      mkdirSync(svc, { recursive: true });
      writeFileSync(path.join(svc, 'clean.ts'), 'export const x = 1;\n');
      if (scanJ10NoRawFs(tmp).length !== 0) throw new Error('self-test: clean tree must pass');
      writeFileSync(path.join(svc, 'evil.ts'), "import fs from 'node:fs';\nexport const y = () => fs.readFileSync('/etc/passwd');\n");
      if (scanJ10NoRawFs(tmp).length === 0) throw new Error('self-test: fs usage must be blocked');
      // runWorkspace.ts reste exempt
      writeFileSync(path.join(tmp, J10_DIR, 'runWorkspace.ts'), "import fs from 'node:fs';\nexport const z = () => fs.lstat('/x');\n");
      const v = scanJ10NoRawFs(tmp);
      if (v.length !== 1 || !v[0].includes('evil.ts')) throw new Error(`self-test: only evil.ts should be flagged, got ${v}`);
      console.log('[guard-j10-no-raw-fs] self-test OK (dérive fs bloquée, runWorkspace.ts exempt)');
      process.exit(1); // le self-test DOIT échouer globalement (dérive contrôlée)
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  const root = process.cwd();
  const violations = scanJ10NoRawFs(root);
  if (violations.length > 0) {
    console.error('[guard-j10-no-raw-fs] FAIL — accès fs hors runWorkspace.ts dans backend/src/services/j10 :');
    for (const v of violations) console.error(`  - ${v}`);
    console.error('Tout artefact doit passer par RunWorkspace.resolveRunArtifactPath (insight-05).');
    process.exit(1);
  }
  console.log('[guard-j10-no-raw-fs] PASS: aucun fs.* hors runWorkspace.ts dans backend/src/services/j10');
}

main();
