#!/usr/bin/env node
/**
 * guard-no-provider-fetch — gate CI US-SEC-05 (J8-SEC, zero-secret browser) :
 * AUCUN appel direct à un domaine de fournisseur LLM hors du client proxy
 * `services/llmProxyClient.ts` (qui ne parle qu'au backend `/api/llm/*`) et hors
 * la règle "modèles locaux" (loopback localhost/127.0.0.1/[::1], sans clé).
 *
 * Contrôle : grep bloquant des domaines fournisseurs dans les sources front
 * (services/ components/ hooks/ utils/ stores/ contexts/ config/ scripts/
 * App.tsx index.tsx vite.config.ts). Toute occurrence = FAIL (exit 1).
 *
 * Exclusions documentées (faux positifs intentionnels) :
 *   - chemins tests, __tests__, fixtures, snapshots, et fichiers de test (.test/.spec/.snap) ;
 *   - Markdown (docs) ; node_modules ; backend/ ; dist/ ;
 *   - `scripts/ci/` (les scripts de gate eux-mêmes contiennent les patterns).
 *
 * Le seul endroit autorisé à connaître `/api/llm/*` pour le chat est
 * `services/llmProxyClient.ts` ; les URLs loopback (locaux) restent autorisées
 * dans les fichiers de la règle locaux (lmStudioService, localLLMProfileService,
 * routeDetectionService, LocalLLMProfileCard, etc.).
 *
 * Usage :
 *   node scripts/ci/guard-no-provider-fetch.mjs                # scan -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-no-provider-fetch.mjs --root .       # racine explicite
 *   node scripts/ci/guard-no-provider-fetch.mjs --self-test    # hit contrôlé -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = domaine fournisseur détecté (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

/** Domaines des fournisseurs LLM cloud (+ endpoints mock Arc-LLM API). */
const PROVIDER_DOMAIN_PATTERNS = [
  { name: 'openai', re: /api\.openai\.com/g },
  { name: 'anthropic', re: /api\.anthropic\.com/g },
  { name: 'mistral', re: /api\.mistral\.ai/g },
  { name: 'google-genai', re: /generativelanguage\.googleapis\.com/g },
  { name: 'xai', re: /api\.x\.ai\b/g },
  { name: 'dashscope-qwen', re: /dashscope\.aliyuncs\.com/g },
  { name: 'moonshot-kimi', re: /api\.moonshot\.ai/g },
  { name: 'kimi-k2', re: /kimi-k2\.ai/g },
  { name: 'perplexity', re: /api\.perplexity\.ai/g },
  { name: 'deepseek', re: /api\.deepseek\.com/g },
  { name: 'arc-llm-api', re: /arc-llm-api\.com/g },
  { name: 'openrouter', re: /openrouter\.ai/g },
  { name: 'together', re: /api\.together\.xyz/g },
];

const FRONT_SOURCE_DIRS = ['services', 'components', 'hooks', 'utils', 'stores', 'contexts', 'config', 'scripts'];
const FRONT_SOURCE_FILES = ['App.tsx', 'index.tsx', 'vite.config.ts'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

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
    for (const { name, re } of PROVIDER_DOMAIN_PATTERNS) {
      re.lastIndex = 0;
      if (re.test(content)) {
        hits.push({ file: rel, pattern: name });
      }
    }
  }
  return hits;
}

function main() {
  const args = process.argv.slice(2);
  const selfTest = args.includes('--self-test');
  const rootFlagIndex = args.indexOf('--root');
  const root = rootFlagIndex >= 0 ? path.resolve(args[rootFlagIndex + 1]) : path.resolve(process.cwd());

  if (selfTest) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-no-provider-fetch-'));
    try {
      const dir = path.join(tmp, 'services');
      writeFileSync(path.join(tmp, 'package.json'), '{}');
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'leak.ts'), "export const URL = 'https://api.openai.com/v1/chat/completions';\n");
      const hits = scanRoot(tmp);
      if (hits.length > 0) {
        console.log(
          `[guard-no-provider-fetch] SELF-TEST OK: hit contrôlé détecté (${hits[0].pattern} dans ${hits[0].file}) -> exit 1 attendu`,
        );
        process.exit(1);
      }
      console.error("[guard-no-provider-fetch] SELF-TEST FAILED: le hit contrôlé n'a pas été détecté");
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const hits = scanRoot(root);
  if (hits.length > 0) {
    console.error(`[guard-no-provider-fetch] FAIL: ${hits.length} domaine(s) fournisseur détecté(s) hors client proxy :`);
    for (const hit of hits) {
      console.error(`  - ${hit.file}: pattern '${hit.pattern}'`);
    }
    console.error(
      '[guard-no-provider-fetch] Règle J8-SEC : aucun fetch vers un domaine fournisseur hors services/llmProxyClient.ts et hors la règle locaux (loopback, sans clé).',
    );
    process.exit(1);
  }
  console.log('[guard-no-provider-fetch] PASS: aucun domaine fournisseur LLM dans les sources front (hors tests/docs).');
  process.exit(0);
}

main();
