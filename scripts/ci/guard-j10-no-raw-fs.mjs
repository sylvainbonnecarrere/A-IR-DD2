#!/usr/bin/env node
/**
 * guard-j10-no-raw-fs — US-J10-18 (insight-05, US-J10-04) : tout accès `fs.*` dans
 * `backend/src/services/j10/` et `backend/src/services/artifacts/` est INTERDIT hors des
 * résolveurs confinés `runWorkspace.ts` et `artifactResolver.ts`. Les handlers d'effets
 * (LLM/outils/sandbox) doivent passer par ces résolveurs. Les tests (`__tests__/`) sont exclus.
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

const SCOPES = [
  { directory: 'backend/src/services/j10', exemptFile: 'runWorkspace.ts' },
  { directory: 'backend/src/services/artifacts', exemptFile: 'artifactResolver.ts' },
];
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
  const violations = [];
  for (const scope of SCOPES) {
    const base = path.join(rootDir, scope.directory);
    for (const file of listTsFiles(base)) {
      if (path.basename(file) === scope.exemptFile) continue;
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (FS_IMPORT_RE.test(line) || FS_CALL_RE.test(line)) {
          violations.push(`${path.relative(rootDir, file)}:${i + 1}`);
        }
      });
    }
  }
  return violations;
}

function main() {
  if (process.argv.includes('--self-test')) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-j10-no-raw-fs-'));
    try {
      const svc = path.join(tmp, SCOPES[0].directory, 'handlers');
      const artifactSvc = path.join(tmp, SCOPES[1].directory, 'handlers');
      mkdirSync(svc, { recursive: true });
      mkdirSync(artifactSvc, { recursive: true });
      writeFileSync(path.join(svc, 'clean.ts'), 'export const x = 1;\n');
      writeFileSync(path.join(artifactSvc, 'clean.ts'), 'export const x = 1;\n');
      if (scanJ10NoRawFs(tmp).length !== 0) throw new Error('self-test: clean tree must pass');
      writeFileSync(path.join(svc, 'evil.ts'), "import fs from 'node:fs';\nexport const y = () => fs.readFileSync('/etc/passwd');\n");
      writeFileSync(
        path.join(artifactSvc, 'evil.ts'),
        "import fs from 'node:fs';\nexport const y = () => fs.readFileSync('/etc/passwd');\n",
      );
      if (scanJ10NoRawFs(tmp).length !== 2) throw new Error('self-test: fs usage must be blocked in both scopes');
      writeFileSync(
        path.join(tmp, SCOPES[0].directory, 'runWorkspace.ts'),
        "import fs from 'node:fs';\nexport const z = () => fs.lstat('/x');\n",
      );
      writeFileSync(
        path.join(tmp, SCOPES[1].directory, 'artifactResolver.ts'),
        "import fs from 'node:fs';\nexport const z = () => fs.lstat('/x');\n",
      );
      const v = scanJ10NoRawFs(tmp);
      if (v.length !== 2 || v.some((violation) => !violation.includes('evil.ts'))) {
        throw new Error(`self-test: only evil.ts files should be flagged, got ${v}`);
      }
      console.log('[guard-j10-no-raw-fs] self-test OK (dérive fs bloquée, résolveurs confinés exemptés)');
      process.exit(1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  const root = process.cwd();
  const violations = scanJ10NoRawFs(root);
  if (violations.length > 0) {
    console.error('[guard-j10-no-raw-fs] FAIL — accès fs hors des résolveurs confinés :');
    for (const v of violations) console.error(`  - ${v}`);
    console.error('Tout artefact doit passer par RunWorkspace ou ArtifactResolver (insight-05, US-EZIM-G1-06).');
    process.exit(1);
  }
  console.log('[guard-j10-no-raw-fs] PASS: aucun fs.* hors des résolveurs dans services/j10 et services/artifacts');
}

main();
