#!/usr/bin/env node
/**
 * guard-env-example — gate CI US-EZIM-G0-01 (Gate 0 EZIM) : parité et hygiène
 * de `backend/.env.example` pour les variables J10-RUNTIME.
 *
 * Règles :
 *   1. PARITÉ : chaque variable `J10_*` (et `LOCAL_ENDPOINTS_REQUIRE_AUTH`, lot L1-3b) lue par le backend
 *      (`process.env.J10_X` / `env.J10_X` sous `backend/src`, hors tests) doit
 *      être documentée dans `backend/.env.example` (commentaire admis) ;
 *   2. ZÉRO SECRET : aucune ligne non commentée de `.env.example` ne doit
 *      contenir une valeur ressemblant à un secret (préfixes de clés connues,
 *      bloc PEM, etc.). Les placeholders `change-me-…` sont attendus.
 *
 * Usage :
 *   node scripts/ci/guard-env-example.mjs                # scan du repo (exit 1 si violation)
 *   node scripts/ci/guard-env-example.mjs --root DIR     # racine explicite
 *   node scripts/ci/guard-env-example.mjs --self-test    # dérives contrôlées -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = violation détectée (ou dérive non bloquée en
 * --self-test), 2 = erreur d'usage.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

const SCAN_DIR = 'backend/src';
const ENV_EXAMPLE = 'backend/.env.example';

/** Variables J10_* (et LOCAL_ENDPOINTS_REQUIRE_AUTH, lot L1-3b) lues par le code backend (accès direct). */
const ENV_ACCESS_RE = /(?:process\.env|env)\.(?:J10_[A-Z][A-Z0-9_]*|LOCAL_ENDPOINTS_REQUIRE_AUTH)/g;

/** Valeurs ressemblant à un secret, interdites hors commentaires. */
const SECRET_PATTERNS = [
  { name: 'clé API préfixée sk-', re: /sk-[A-Za-z0-9_-]{8,}/ },
  { name: 'bloc PEM', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'clé cloud AKIA', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'token GitHub ghp_', re: /ghp_[A-Za-z0-9]{20,}/ },
  { name: 'token Slack xox', re: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
];

function isExcludedPath(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  if (/(^|\/)(node_modules|dist)(\/|$)/.test(normalized)) return true;
  if (/(^|\/)__tests__(\/|$)/.test(normalized)) return true;
  if (/\.(test|spec)\.ts$/.test(normalized)) return true;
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
    if (statSync(full).isDirectory()) {
      if (!isExcludedPath(rel)) walkFiles(full, base, acc);
    } else if (!isExcludedPath(rel) && /\.(ts|js|cjs|mjs)$/.test(entry)) {
      acc.push(rel);
    }
  }
  return acc;
}

/** Variables J10_* effectivement lues par le code backend. */
export function collectBackendJ10EnvVars(rootDir) {
  const vars = new Set();
  const srcDir = path.join(rootDir, SCAN_DIR);
  for (const rel of walkFiles(srcDir, rootDir)) {
    const content = readFileSync(path.join(rootDir, rel), 'utf8');
    for (const match of content.matchAll(ENV_ACCESS_RE)) {
      vars.add(match[0].split('.').pop());
    }
  }
  return [...vars].sort();
}

/** Violations détectées sur un repo donné. */
export function scanEnvExample(rootDir) {
  const violations = [];
  const envExamplePath = path.join(rootDir, ENV_EXAMPLE);
  if (!existsSync(envExamplePath)) {
    return [`${ENV_EXAMPLE}: fichier absent`];
  }
  const envExample = readFileSync(envExamplePath, 'utf8');

  for (const varName of collectBackendJ10EnvVars(rootDir)) {
    if (!envExample.includes(varName)) {
      violations.push(`parité: ${varName} lu dans backend/src mais absent de ${ENV_EXAMPLE}`);
    }
  }

  envExample.split(/\r?\n/).forEach((line, index) => {
    if (line.trimStart().startsWith('#')) return;
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.re.test(line)) {
        violations.push(`${ENV_EXAMPLE}:${index + 1}: valeur ressemblant à un secret (${pattern.name})`);
      }
    }
  });

  return violations;
}

/** Dérives contrôlées : le guard DOIT les bloquer (violations attendues). */
function runSelfTest() {
  const tmp = mkdtempSync(path.join(tmpdir(), 'guard-env-example-'));
  try {
    mkdirSync(path.join(tmp, 'backend/src/services'), { recursive: true });
    writeFileSync(path.join(tmp, 'backend/src/services/fake.ts'), 'export const x = process.env.J10_FAKE_SELF_TEST;\n');

    // Dérive 1 : variable absente de .env.example -> violation attendue.
    writeFileSync(path.join(tmp, 'backend/.env.example'), '# vide\nMONGO_USER=admin\n');
    const missing = scanEnvExample(tmp);

    // Dérive 2 : valeur ressemblant à un secret -> violation attendue.
    writeFileSync(path.join(tmp, 'backend/.env.example'), 'J10_FAKE_SELF_TEST=sk-abcdefghijklmnopqrstuvwxyz123456\n');
    const secret = scanEnvExample(tmp);

    // Témoin : fixture propre -> aucune violation.
    writeFileSync(path.join(tmp, 'backend/.env.example'), '# J10_FAKE_SELF_TEST documentée\n# J10_FAKE_SELF_TEST=change-me-value\n');
    const clean = scanEnvExample(tmp);

    const blocked = missing.some((v) => v.includes('J10_FAKE_SELF_TEST')) && secret.some((v) => v.includes('secret')) && clean.length === 0;
    if (!blocked) {
      console.error("self-test FAILED: une dérive contrôlée n'a pas été bloquée");
      console.error({ missing, secret, clean });
      return 0;
    }
    return 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    process.exitCode = runSelfTest();
    return;
  }
  const rootFlag = args.indexOf('--root');
  const rootDir = rootFlag >= 0 && args[rootFlag + 1] ? path.resolve(args[rootFlag + 1]) : path.resolve(SCRIPT_DIR, '../..');

  const violations = scanEnvExample(rootDir);
  if (violations.length > 0) {
    console.error('guard-env-example: FAIL');
    for (const violation of violations) {
      console.error(`  - ${violation}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(`guard-env-example: PASS (${collectBackendJ10EnvVars(rootDir).join(', ')} couvertes, zéro secret)`);
}

main();
