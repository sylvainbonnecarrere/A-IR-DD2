#!/usr/bin/env node
/**
 * guard-sanitized-render — gate CI US-SEC-07 (J8-SEC) :
 * TOUT rendu de HTML dynamique dans le front DOIT passer par le wrapper
 * `utils/sanitizeHtml.ts` (DOMPurify, config stricte).
 *
 * Contrôle (grep bloquant) sur les sources front (services/ components/ hooks/
 * utils/ stores/ contexts/ config/ scripts/ + App.tsx index.tsx vite.config.ts) :
 *   - `dangerouslySetInnerHTML={{ __html: X }}` : autorisé UNIQUEMENT si le fichier
 *     importe `utils/sanitizeHtml` ET si chaque expression `__html` passe par une
 *     fonction `sanitize*` du wrapper (ex. `__html: sanitizeHtml(md)`) ;
 *   - `.innerHTML = X` / `insertAdjacentHTML(...)` / `srcDoc={X}` : idem, X doit
 *     contenir `sanitize` ;
 *   - `document.write(` : interdit partout.
 * Toute autre occurrence = FAIL (exit 1).
 *
 * Exclusions documentées (faux positifs intentionnels) :
 *   - chemins tests, __tests__, fixtures, snapshots, fichiers .test/.spec/.snap ;
 *   - Markdown (docs) ; node_modules ; backend/ ; dist/ ;
 *   - `scripts/ci/` (les gates CI eux-mêmes contiennent les patterns).
 *
 * Usage :
 *   node scripts/ci/guard-sanitized-render.mjs                # scan -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-sanitized-render.mjs --root .       # racine explicite
 *   node scripts/ci/guard-sanitized-render.mjs --self-test    # hit contrôlé -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = rendu HTML non sanitizé détecté (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const FRONT_SOURCE_DIRS = ['services', 'components', 'hooks', 'utils', 'stores', 'contexts', 'config', 'scripts'];
const FRONT_SOURCE_FILES = ['App.tsx', 'index.tsx', 'vite.config.ts'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

const SANITIZE_IMPORT_RE = /from\s+['"][^'"]*utils\/sanitizeHtml['"]/;
const SANITIZE_CALL_RE = /\bsanitize[A-Za-z]*\s*\(/;
const DANGEROUS_SET_RE = /dangerouslySetInnerHTML\s*=\s*\{\{([^}]*)\}\}/gs;
const HTML_EXPR_RE = /__html\s*:\s*([^,}]+)/;
const INNER_HTML_ASSIGN_RE = /\.innerHTML\s*=(?!=)([^;\n]+)/g;
const INSERT_ADJACENT_HTML_RE = /insertAdjacentHTML\s*\(([^)]*)\)/g;
const SRCDOC_RE = /\bsrcDoc\s*=\s*\{\{?([^}\n]+)/gi;
const DOCUMENT_WRITE_RE = /document\.write(?:ln)?\s*\(/g;

function isExcludedPath(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  if (/(^|\/)(node_modules|backend|dist)(\/|$)/.test(normalized)) return true;
  if (/(^|\/)scripts\/ci(\/|$)/.test(normalized)) return true; // les gates CI contiennent les patterns eux-mêmes
  if (/(^|\/)(tests?|__tests__|fixtures?|snapshots?)(\/|$)/.test(normalized)) return true;
  if (/\.(test|spec|snap|fixture)\.[cm]?[jt]sx?$/.test(normalized)) return true;
  if (normalized.endsWith('.md')) return true;
  return false;
}

function walkFiles(dir, base, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry);
    const rel = path.relative(base, full);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      walkFiles(full, base, acc);
    } else if (SOURCE_EXTENSIONS.has(path.extname(entry))) {
      acc.push({ full, rel });
    }
  }
  return acc;
}

function collectFiles(root) {
  const files = [];
  for (const dir of FRONT_SOURCE_DIRS) {
    files.push(...walkFiles(path.join(root, dir), root));
  }
  for (const file of FRONT_SOURCE_FILES) {
    const full = path.join(root, file);
    try {
      statSync(full);
      files.push({ full, rel: file });
    } catch {
      // fichier absent : ok
    }
  }
  return files.filter(({ rel }) => !isExcludedPath(rel));
}

function scanContent(rel, content) {
  const hits = [];
  const importsWrapper = SANITIZE_IMPORT_RE.test(content) || rel === 'utils/sanitizeHtml.ts';

  let m;
  DANGEROUS_SET_RE.lastIndex = 0;
  while ((m = DANGEROUS_SET_RE.exec(content)) !== null) {
    const inner = m[1];
    const expr = HTML_EXPR_RE.exec(inner)?.[1] ?? '';
    if (!(importsWrapper && SANITIZE_CALL_RE.test(expr))) {
      hits.push({ file: rel, pattern: `dangerouslySetInnerHTML non sanitizé (__html: ${expr.trim().slice(0, 60) || '?'})` });
    }
  }

  INNER_HTML_ASSIGN_RE.lastIndex = 0;
  while ((m = INNER_HTML_ASSIGN_RE.exec(content)) !== null) {
    if (!(importsWrapper && SANITIZE_CALL_RE.test(m[1]))) {
      hits.push({ file: rel, pattern: `.innerHTML non sanitizé (= ${m[1].trim().slice(0, 60)})` });
    }
  }

  INSERT_ADJACENT_HTML_RE.lastIndex = 0;
  while ((m = INSERT_ADJACENT_HTML_RE.exec(content)) !== null) {
    if (!(importsWrapper && SANITIZE_CALL_RE.test(m[1]))) {
      hits.push({ file: rel, pattern: `insertAdjacentHTML non sanitizé (${m[1].trim().slice(0, 60)})` });
    }
  }

  SRCDOC_RE.lastIndex = 0;
  while ((m = SRCDOC_RE.exec(content)) !== null) {
    if (!(importsWrapper && SANITIZE_CALL_RE.test(m[1]))) {
      hits.push({ file: rel, pattern: `srcDoc non sanitizé (${m[1].trim().slice(0, 60)})` });
    }
  }

  DOCUMENT_WRITE_RE.lastIndex = 0;
  while ((m = DOCUMENT_WRITE_RE.exec(content)) !== null) {
    hits.push({ file: rel, pattern: 'document.write interdit' });
  }

  return hits;
}

function scanRoot(root) {
  const hits = [];
  for (const { full, rel } of collectFiles(root)) {
    let content;
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    hits.push(...scanContent(rel, content));
  }
  return hits;
}

function main() {
  const args = process.argv.slice(2);
  const selfTest = args.includes('--self-test');
  const rootFlagIndex = args.indexOf('--root');
  const root = rootFlagIndex >= 0 ? path.resolve(args[rootFlagIndex + 1]) : path.resolve(process.cwd());

  if (selfTest) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-sanitized-render-'));
    try {
      const dir = path.join(tmp, 'components');
      writeFileSync(path.join(tmp, 'package.json'), '{}');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        path.join(dir, 'evil.tsx'),
        'export const Evil = ({ md }: { md: string }) => <div dangerouslySetInnerHTML={{ __html: md }} />;\n',
      );
      writeFileSync(
        path.join(dir, 'ok.tsx'),
        "import { sanitizeHtml } from '../utils/sanitizeHtml';\nexport const Ok = ({ md }: { md: string }) => <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(md) }} />;\n",
      );
      const hits = scanRoot(tmp);
      if (hits.length === 1 && hits[0].file === 'components/evil.tsx') {
        console.log(
          `[guard-sanitized-render] SELF-TEST OK: hit contrôlé détecté (${hits[0].pattern}) -> exit 1 attendu ; le rendu sanitizé (ok.tsx) n'est pas signalé`,
        );
        process.exit(1);
      }
      console.error(`[guard-sanitized-render] SELF-TEST FAILED: hits inattendus: ${JSON.stringify(hits)}`);
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const hits = scanRoot(root);
  if (hits.length > 0) {
    console.error(`[guard-sanitized-render] FAIL: ${hits.length} rendu(s) HTML dynamique non sanitizé(s) :`);
    for (const hit of hits) {
      console.error(`  - ${hit.file}: ${hit.pattern}`);
    }
    console.error(
      '[guard-sanitized-render] Règle US-SEC-07 : tout dangerouslySetInnerHTML / innerHTML / insertAdjacentHTML / srcDoc doit passer par utils/sanitizeHtml.ts (sanitizeHtml/sanitizeUrl).',
    );
    process.exit(1);
  }
  console.log('[guard-sanitized-render] PASS: aucun rendu HTML dynamique hors wrapper utils/sanitizeHtml.ts (hors tests/docs).');
  process.exit(0);
}

main();
