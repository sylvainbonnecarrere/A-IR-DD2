#!/usr/bin/env node
/**
 * guard-no-secret-localstorage — gate CI US-SEC-10 (J8-SEC, zero-secret browser) :
 * AUCUN accès `localStorage` avec un nom de clé « secret-like » côté front, hors
 * allowlist documentée. Les secrets guest vivent dans `sessionStorage` (scopé à
 * l'onglet, wiped on `pagehide` — US-SEC-08) via `utils/guestDataUtils.ts`
 * (`readGuestSecret`/`writeGuestSecret`/`removeGuestSecret`) ; en mode
 * authentifié, aucune clé n'est lue/écrite dans le navigateur (vault write-only
 * `POST /api/llm/credentials`, US-SEC-02/05/10).
 *
 * Contrôle : grep bloquant des accès `localStorage.setItem/getItem/removeItem`
 * et `localStorage[...]` dont le nom de clé match un pattern secret-like :
 *   `api_key`, `apikey`, `api-key`, `token`, `secret`, `sk-`, `AIza`, `xai-`, `ghp_`
 * dans les sources front (services/ components/ hooks/ utils/ stores/ contexts/
 * config/ providers/ scripts/ + App.tsx index.tsx vite.config.ts).
 *
 * Allowlist documentée (seul `utils/guestDataUtils.ts` : migration one-shot d'une
 * copie legacy `localStorage` vers `sessionStorage` puis suppression, et wipe
 * défensif — insight-06 §1). Toute autre occurrence = FAIL (exit 1).
 *
 * Exclusions (faux positifs intentionnels) : chemins tests, __tests__, fixtures,
 * snapshots, fichiers .test/.spec/.snap ; Markdown (docs) ; node_modules ;
 * backend/ ; dist/ ; scripts/ci/ (les gates contiennent les patterns eux-mêmes).
 *
 * Note : une clé passée par variable (`localStorage.getItem(key)`) n'est pas
 * résoluble statiquement — elle n'est pas matchée ; les accès directs littéraux
 * et les membres (`GUEST_SECRET_KEYS.ARC_LLM_API_KEY`) le sont.
 *
 * Usage :
 *   node scripts/ci/guard-no-secret-localstorage.mjs                # scan -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-no-secret-localstorage.mjs --root .       # racine explicite
 *   node scripts/ci/guard-no-secret-localstorage.mjs --self-test    # hit contrôlé -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = accès localStorage secret-like détecté (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

/** Patterns « secret-like » appliqués au nom de clé (expression passée à l'appel). */
const SECRET_LIKE_KEY_PATTERNS = [
  { name: 'api_key/apikey/api-key', re: /api[\s_-]*key/i },
  { name: 'token', re: /token/i },
  { name: 'secret', re: /secret/i },
  { name: 'sk-', re: /\bsk-/i },
  { name: 'AIza', re: /AIza/ },
  { name: 'xai-', re: /xai-/i },
  { name: 'ghp_', re: /ghp_/i },
];

/** Accès localStorage : `localStorage.getItem(k)` / `window.localStorage.setItem(k, v)` / `localStorage[k]`. */
const LOCALSTORAGE_ACCESS_RES = [
  /(?:window\.)?localStorage\s*\.\s*(?:setItem|getItem|removeItem)\s*\(\s*([^,)]+)/g,
  /(?:window\.)?localStorage\s*\[\s*([^\]]+)\]/g,
];

const FRONT_SOURCE_DIRS = ['services', 'components', 'hooks', 'utils', 'stores', 'contexts', 'config', 'providers', 'scripts'];
const FRONT_SOURCE_FILES = ['App.tsx', 'index.tsx', 'vite.config.ts'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

/**
 * Allowlist documentée : seul `utils/guestDataUtils.ts` peut toucher à
 * `localStorage` avec une clé secret-like (migration one-shot legacy +
 * wipe défensif — US-SEC-08, insight-06 §1).
 */
const ALLOWED_FILES = new Set(['utils/guestDataUtils.ts']);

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

function scanRoot(root) {
  const hits = [];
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

  for (const { full, rel } of files) {
    if (isExcludedPath(rel)) continue;
    let content;
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    for (const accessRe of LOCALSTORAGE_ACCESS_RES) {
      accessRe.lastIndex = 0;
      let m;
      while ((m = accessRe.exec(content)) !== null) {
        const keyExpr = (m[1] ?? '').trim();
        if (!keyExpr) continue;
        for (const { name, re } of SECRET_LIKE_KEY_PATTERNS) {
          re.lastIndex = 0;
          if (re.test(keyExpr)) {
            hits.push({ file: rel, pattern: name, access: keyExpr.slice(0, 80) });
            break;
          }
        }
      }
    }
  }
  // Allowlist : les hits dans les fichiers autorisés ne comptent pas.
  return hits.filter((h) => !ALLOWED_FILES.has(h.file));
}

function main() {
  const args = process.argv.slice(2);
  const selfTest = args.includes('--self-test');
  const rootFlagIndex = args.indexOf('--root');
  const root = rootFlagIndex >= 0 ? path.resolve(args[rootFlagIndex + 1]) : path.resolve(process.cwd());

  if (selfTest) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-no-secret-localstorage-'));
    try {
      writeFileSync(path.join(tmp, 'package.json'), '{}');
      const services = path.join(tmp, 'services');
      const utils = path.join(tmp, 'utils');
      mkdirSync(services, { recursive: true });
      mkdirSync(utils, { recursive: true });
      // Fuite contrôlée : clés secret-like en localStorage hors allowlist.
      writeFileSync(
        path.join(services, 'leak.ts'),
        [
          "export const save = (v: string) => localStorage.setItem('arc_llm_api_key', v);",
          "export const read = () => localStorage.getItem(\"apiKey\");",
          "export const wipe = () => localStorage.removeItem('sk-live-placeholder');",
          "export const byIndex = () => localStorage['ghp_token_placeholder'];",
          "export const ok = () => localStorage.getItem('guest_workflow_v1');",
        ].join('\n') + '\n',
      );
      // Allowlist : utils/guestDataUtils.ts peut toucher aux clés legacy (migration one-shot).
      writeFileSync(
        path.join(utils, 'guestDataUtils.ts'),
        "export const migrate = () => localStorage.removeItem('arc_llm_api_key');\n",
      );
      const hits = scanRoot(tmp);
      const patterns = hits.map((h) => h.pattern);
      const expected = ['api_key/apikey/api-key', 'token'];
      const missing = expected.filter((e) => !patterns.some((p) => p === e));
      const allowlisted = hits.filter((h) => h.file === 'utils/guestDataUtils.ts');
      if (hits.length >= 3 && missing.length === 0 && allowlisted.length === 0) {
        console.log(
          `[guard-no-secret-localstorage] SELF-TEST OK: hits contr\u00f4l\u00e9s d\u00e9tect\u00e9s (${hits.map((h) => `${h.pattern} dans ${h.file}`).join(' | ')}) -> exit 1 attendu`,
        );
        process.exit(1);
      }
      console.error(
        `[guard-no-secret-localstorage] SELF-TEST FAILED: hits=${JSON.stringify(hits)} attendus>=3 patterns=${JSON.stringify(expected)} sans hit allowlist`,
      );
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const hits = scanRoot(root);
  if (hits.length > 0) {
    console.error(`[guard-no-secret-localstorage] FAIL: ${hits.length} acc\u00e8s localStorage secret-like d\u00e9tect\u00e9(s) hors allowlist :`);
    for (const hit of hits) {
      console.error(`  - ${hit.file}: pattern '${hit.pattern}' sur cl\u00e9 '${hit.access}'`);
    }
    console.error(
      '[guard-no-secret-localstorage] R\u00e8gle J8-SEC (US-SEC-08/10) : aucun secret en localStorage ; secrets guest = sessionStorage via utils/guestDataUtils.ts (seul fichier allowlist\u00e9, migration one-shot) ; mode auth = vault write-only, jamais de lecture navigateur.',
    );
    process.exit(1);
  }
  console.log(
    '[guard-no-secret-localstorage] PASS: aucun acc\u00e8s localStorage avec cl\u00e9 secret-like dans les sources front (hors allowlist utils/guestDataUtils.ts, tests/docs).',
  );
  process.exit(0);
}

main();
