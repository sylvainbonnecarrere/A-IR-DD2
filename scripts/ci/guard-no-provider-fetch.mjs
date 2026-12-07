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
 * Règle US-SEC-06 (modèles locaux) : un `fetch` DIRECT vers une URL loopback
 * (littéral `localhost:`/`127.0.0.1:`/`[::1]:` dans l'appel, ou template
 * `${...endpoint...}` non construite depuis `config/api.config.ts`) n'est
 * autorisé que dans LOCAL_RULE_FILES, et ces fichiers doivent importer
 * `utils/localEndpointValidation` (validation loopback stricte côté client :
 * http(s), hôte localhost/127.0.0.1/[::1], port explicite, aucun credential).
 * Un provider cloud sans clé ne passe JAMAIS en direct (fuite de prompts).
 *
 * Usage :
 *   node scripts/ci/guard-no-provider-fetch.mjs                # scan -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-no-provider-fetch.mjs --root .       # racine explicite
 *   node scripts/ci/guard-no-provider-fetch.mjs --self-test    # hit contrôlé -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = domaine fournisseur ou fetch loopback non conforme détecté (FAIL), 2 = erreur d'usage.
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
  // US-J9-07 : GLM (Zhipu) — endpoints natifs, jamais d'appel direct depuis le front.
  { name: 'zhipu-glm', re: /api\.zhipu\.ai/g },
  { name: 'zhipu-glm-bigmodel', re: /open\.bigmodel\.cn/g },
  { name: 'arc-llm-api', re: /arc-llm-api\.com/g },
  { name: 'openrouter', re: /openrouter\.ai/g },
  { name: 'together', re: /api\.together\.xyz/g },
  // US-J9-20 : Amazon Bedrock (bedrock-runtime.* / bedrock.*) — proxy BFF
  // UNIQUEMENT, jamais d'appel direct depuis le navigateur avec le secret.
  { name: 'aws-amazonaws', re: /amazonaws\.com/g },
];

const FRONT_SOURCE_DIRS = ['services', 'components', 'hooks', 'utils', 'stores', 'contexts', 'config', 'scripts'];
const FRONT_SOURCE_FILES = ['App.tsx', 'index.tsx', 'vite.config.ts'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

/**
 * Règle US-SEC-06 : fichiers autorisés à effectuer un fetch DIRECT loopback
 * (ils doivent importer utils/localEndpointValidation pour valider l'URL).
 */
const LOCAL_RULE_FILES = new Set([
  'services/lmStudioService.ts',
  'services/adapters/LocalLLMAdapter.ts',
  'utils/localEndpointValidation.ts',
]);

/** fetch('http://localhost:1234/...') / fetch(`http://[::1]:${port}`) — littéral loopback dans l'appel. */
const DIRECT_LOOPBACK_FETCH_LITERAL_RES = [
  { name: 'fetch-loopback-literal', re: /fetch\s*\(\s*[`'"]\s*(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]):(?:\d|\$\{)/i },
];

/** fetch(`${endpoint}/v1/...`) — template contenant une variable endpoint, hors builders backend connus. */
const FETCH_TEMPLATE_RE = /fetch\s*\(\s*`([^`]*)`/g;
const BACKEND_URL_BUILDER_RE = /getBackendUrl|API_BASE_URL|BACKEND_URL|buildBackendUrl|buildLMStudioProxyUrl|api\.config/i;

function localRuleHits(rel, content) {
  const hits = [];
  for (const { name, re } of DIRECT_LOOPBACK_FETCH_LITERAL_RES) {
    re.lastIndex = 0;
    if (re.test(content)) {
      hits.push({ pattern: name });
    }
  }
  FETCH_TEMPLATE_RE.lastIndex = 0;
  let m;
  while ((m = FETCH_TEMPLATE_RE.exec(content)) !== null) {
    const tpl = m[1];
    if (/\$\{[^}]*endpoint/i.test(tpl) && !BACKEND_URL_BUILDER_RE.test(tpl)) {
      hits.push({ pattern: 'fetch-endpoint-template' });
    }
  }
  return hits
    .map(({ pattern }) => {
      if (!LOCAL_RULE_FILES.has(rel)) {
        return { file: rel, pattern: `${pattern} hors fichiers de la règle locaux (US-SEC-06)` };
      }
      if (rel !== 'utils/localEndpointValidation.ts' && !/localEndpointValidation/.test(content)) {
        return { file: rel, pattern: `${pattern} sans import de utils/localEndpointValidation (US-SEC-06)` };
      }
      return null;
    })
    .filter(Boolean);
}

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
    hits.push(...localRuleHits(rel, content));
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
      // US-SEC-06 : fetch direct loopback hors fichiers de la règle locaux
      writeFileSync(
        path.join(dir, 'direct-loopback.ts'),
        "export const call = () => fetch('http://127.0.0.1:9999/v1/chat/completions');\n",
      );
      // US-SEC-06 : fetch direct loopback dans un fichier de la règle locale SANS importer le validateur
      writeFileSync(
        path.join(dir, 'lmStudioService.ts'),
        'export const call = (endpoint: string) => fetch(`${endpoint}/v1/chat/completions`);\n',
      );
      const hits = scanRoot(tmp);
      const patterns = hits.map((h) => h.pattern);
      const expected = ['openai', 'fetch-loopback-literal', 'fetch-endpoint-template'];
      const missing = expected.filter((e) => !patterns.some((p) => p.includes(e)));
      if (hits.length > 0 && missing.length === 0) {
        console.log(
          `[guard-no-provider-fetch] SELF-TEST OK: hits contrôlés détectés (${hits.map((h) => `${h.pattern} dans ${h.file}`).join(' | ')}) -> exit 1 attendu`,
        );
        process.exit(1);
      }
      console.error(`[guard-no-provider-fetch] SELF-TEST FAILED: hits=${JSON.stringify(hits)} attendus=${JSON.stringify(expected)}`);
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const hits = scanRoot(root);
  if (hits.length > 0) {
    console.error(`[guard-no-provider-fetch] FAIL: ${hits.length} dérive(s) détectée(s) hors client proxy / règle locaux :`);
    for (const hit of hits) {
      console.error(`  - ${hit.file}: pattern '${hit.pattern}'`);
    }
    console.error(
      '[guard-no-provider-fetch] Règle J8-SEC : aucun fetch vers un domaine fournisseur hors services/llmProxyClient.ts ; règle US-SEC-06 : tout fetch direct loopback doit passer par utils/localEndpointValidation dans un fichier de la règle locaux (loopback strict, sans clé).',
    );
    process.exit(1);
  }
  console.log(
    '[guard-no-provider-fetch] PASS: aucun domaine fournisseur LLM ni fetch direct loopback non conforme dans les sources front (hors tests/docs).',
  );
  process.exit(0);
}

main();
