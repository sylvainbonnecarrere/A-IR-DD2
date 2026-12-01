#!/usr/bin/env node
/**
 * guard-vault-only-decrypt — gate CI US-SEC-10 (J8-SEC, zero-secret browser) :
 * `CredentialVaultService` (`backend/src/services/llm/credentialVault.service.ts`)
 * est le SEUL déchiffreur des clés API LLM (insight-03 §1). Aucun autre fichier
 * de `backend/src` ne doit appeler `getDecryptedApiKey()` ni déchiffrer
 * `apiKeyEncrypted` (les routes masquent depuis l'indice stocké à l'écriture,
 * `LLMConfig.apiKeyMaskedHint`).
 *
 * Règles bloquantes (toute occurrence = FAIL, exit 1) :
 *   R1. appel `getDecryptedApiKey(` hors fichiers autorisés ;
 *   R2. `decrypt(... apiKeyEncrypted ...)` hors `models/LLMConfig.model.ts` (où la
 *       méthode est définie) — aucune route ne déchiffre une clé LLM ;
 *   R3. import de `decrypt` depuis `utils/encryption` dans un fichier `routes/`.
 *
 * Fichiers autorisés (allowlist documentée) :
 *   - `services/llm/credentialVault.service.ts` (le vault — seul déchiffreur) ;
 *   - `models/LLMConfig.model.ts` (définition de la méthode, appelée par le vault).
 *
 * Exclusions : tests (`__tests__/`, `*.test.ts`, fixtures) ; node_modules ; dist.
 * Les autres enveloppes chiffrées (CloudConnectionProfile, userToolRun) ne sont
 * PAS des clés LLM et ne sont pas concernées par R2 (qui cible `apiKeyEncrypted`).
 *
 * Usage :
 *   node scripts/ci/guard-vault-only-decrypt.mjs                # scan backend/src -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-vault-only-decrypt.mjs --root backend/src
 *   node scripts/ci/guard-vault-only-decrypt.mjs --self-test    # hit contrôlé -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = déchiffrement hors vault détecté (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const SOURCE_EXTENSIONS = new Set(['.ts']);

/** Fichiers autorisés à déchiffrer une clé LLM (relatifs à la racine scannée). */
const ALLOWED_DECRYPT_FILES = new Set(['services/llm/credentialVault.service.ts', 'models/LLMConfig.model.ts']);

const GET_DECRYPTED_CALL_RE = /getDecryptedApiKey\s*\(/g;
const DECRYPT_APIKEY_RE = /decrypt\s*\([^)]*apiKeyEncrypted/gi;
const ROUTE_DECRYPT_IMPORT_RE = /import\s*\{[^}]*\bdecrypt\b[^}]*\}\s*from\s*['"][^'"]*utils\/encryption['"]/g;

function isExcludedPath(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  if (/(^|\/)(node_modules|dist)(\/|$)/.test(normalized)) return true;
  if (/(^|\/)__tests__(\/|$)/.test(normalized)) return true;
  if (/(^|\/)fixtures?(\/|$)/.test(normalized)) return true;
  if (/\.test\.ts$/.test(normalized)) return true;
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
  for (const { full, rel } of walkFiles(root, root)) {
    if (isExcludedPath(rel)) continue;
    let content;
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    const normalized = rel.split(path.sep).join('/');
    const allowed = ALLOWED_DECRYPT_FILES.has(normalized);

    if (!allowed) {
      GET_DECRYPTED_CALL_RE.lastIndex = 0;
      if (GET_DECRYPTED_CALL_RE.test(content)) {
        hits.push({ file: normalized, rule: 'R1', pattern: 'getDecryptedApiKey() hors vault/model' });
      }
      DECRYPT_APIKEY_RE.lastIndex = 0;
      if (DECRYPT_APIKEY_RE.test(content)) {
        hits.push({ file: normalized, rule: 'R2', pattern: 'decrypt(...apiKeyEncrypted...) hors model' });
      }
    }
    if (/(^|\/)routes(\/|$)/.test(normalized) && !allowed) {
      ROUTE_DECRYPT_IMPORT_RE.lastIndex = 0;
      if (ROUTE_DECRYPT_IMPORT_RE.test(content)) {
        hits.push({ file: normalized, rule: 'R3', pattern: 'import decrypt (utils/encryption) dans routes/' });
      }
    }
  }
  return hits;
}

function main() {
  const args = process.argv.slice(2);
  const selfTest = args.includes('--self-test');
  const rootFlagIndex = args.indexOf('--root');
  const root = rootFlagIndex >= 0 ? path.resolve(args[rootFlagIndex + 1]) : path.resolve(process.cwd(), 'backend', 'src');

  if (selfTest) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-vault-only-decrypt-'));
    try {
      const routes = path.join(tmp, 'routes');
      const services = path.join(tmp, 'services', 'llm');
      const models = path.join(tmp, 'models');
      const tests = path.join(tmp, '__tests__');
      for (const d of [routes, services, models, tests]) mkdirSync(d, { recursive: true });
      // Fuite contrôlée : une route qui déchiffre la clé LLM.
      writeFileSync(
        path.join(routes, 'evil.routes.ts'),
        [
          "import { decrypt } from '../utils/encryption';",
          'export const leak = (c: any) => c.getDecryptedApiKey();',
          'export const leak2 = (c: any) => decrypt(c.apiKeyEncrypted, c.userId);',
        ].join('\n') + '\n',
      );
      // Fichiers autorisés : le vault appelle getDecryptedApiKey, le model définit la méthode.
      writeFileSync(path.join(services, 'credentialVault.service.ts'), 'export const k = (c: any) => c.getDecryptedApiKey();\n');
      writeFileSync(
        path.join(models, 'LLMConfig.model.ts'),
        'schema.methods.getDecryptedApiKey = function () { return decrypt(this.apiKeyEncrypted, this.userId); };\n',
      );
      // Tests exclus.
      writeFileSync(path.join(tests, 'model.test.ts'), 'it("x", () => expect(c.getDecryptedApiKey()).toBeDefined());\n');

      const hits = scanRoot(tmp);
      const rules = hits.map((h) => h.rule);
      const expected = ['R1', 'R2', 'R3'];
      const missing = expected.filter((r) => !rules.includes(r));
      if (hits.length >= 3 && missing.length === 0 && hits.every((h) => h.file === 'routes/evil.routes.ts')) {
        console.log(
          `[guard-vault-only-decrypt] SELF-TEST OK: hits contr\u00f4l\u00e9s d\u00e9tect\u00e9s (${hits.map((h) => `${h.rule} dans ${h.file}`).join(' | ')}) -> exit 1 attendu`,
        );
        process.exit(1);
      }
      console.error(`[guard-vault-only-decrypt] SELF-TEST FAILED: hits=${JSON.stringify(hits)} attendus=${JSON.stringify(expected)}`);
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const hits = scanRoot(root);
  if (hits.length > 0) {
    console.error(
      `[guard-vault-only-decrypt] FAIL: ${hits.length} d\u00e9chiffrement(s) de cl\u00e9 LLM hors vault d\u00e9tect\u00e9(s) :`,
    );
    for (const hit of hits) {
      console.error(`  - ${hit.file}: [${hit.rule}] ${hit.pattern}`);
    }
    console.error(
      '[guard-vault-only-decrypt] R\u00e8gle J8-SEC (US-SEC-10, insight-03 \u00a71) : seul `services/llm/credentialVault.service.ts` d\u00e9chiffre les cl\u00e9s LLM (via la m\u00e9thode d\u00e9finie dans `models/LLMConfig.model.ts`) ; les routes masquent depuis `apiKeyMaskedHint` stock\u00e9 \u00e0 l\u2019\u00e9criture.',
    );
    process.exit(1);
  }
  console.log(
    '[guard-vault-only-decrypt] PASS: aucun appel de d\u00e9chiffrement de cl\u00e9 LLM hors credentialVault.service.ts / LLMConfig.model.ts (tests exclus).',
  );
  process.exit(0);
}

main();
