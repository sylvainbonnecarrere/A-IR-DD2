#!/usr/bin/env node
/**
 * guard-model-descriptor-mirror — gate CI J9-LLM / US-J9-02 (insight-09 §2) :
 * vérifie que le miroir front `types/llm/modelDescriptor.types.ts` est aligné
 * sur le contrat backend `backend/src/domain/llm/modelDescriptor.ts` :
 *
 *   1. les constantes d'enum `*_VALUES` (ex. PROVENANCE_VALUES) sont identiques
 *      (mêmes valeurs, même ordre) des deux côtés ;
 *   2. pour chaque `XSchema = z.object({ ... })` du backend, l'interface front
 *      `X` (sans suffixe `Schema`) existe et déclare exactement les mêmes champs
 *      (comparaison textuelle des clés, extraction par accolades).
 *
 * Toute dérive = FAIL (exit 1). Usage :
 *   node scripts/ci/guard-model-descriptor-mirror.mjs                # scan -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-model-descriptor-mirror.mjs --root .       # racine explicite
 *   node scripts/ci/guard-model-descriptor-mirror.mjs --self-test    # dérive contrôlée -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = dérive détectée (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const BACKEND_REL = path.join('backend', 'src', 'domain', 'llm', 'modelDescriptor.ts');
const FRONT_REL = path.join('types', 'llm', 'modelDescriptor.types.ts');

/** Extrait le bloc entre accolades ouvrant à `openIndex` (match d'accolades). */
function extractBracedBlock(content, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < content.length; i++) {
    const ch = content[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return content.slice(openIndex + 1, i);
    }
  }
  return null;
}

/** Noms de champs de premier niveau d'un bloc objet/interface (lignes `name:` ou `name?:`). */
function topLevelFieldNames(block) {
  const names = [];
  let depth = 0;
  for (const line of block.split('\n')) {
    if (depth === 0) {
      const match = /^\s*([A-Za-z_$][\w$]*)\??\s*:/.exec(line);
      if (match) names.push(match[1]);
    }
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
  }
  return names;
}

/** Constantes `export const X_VALUES = [ ... ] as const` -> { nom: [valeurs] }. */
function extractValuesConsts(content) {
  const result = {};
  const re = /export const (\w+_VALUES)\s*=\s*\[([\s\S]*?)\]\s*as const/g;
  let match;
  while ((match = re.exec(content)) !== null) {
    const values = [...match[2].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    result[match[1]] = values;
  }
  return result;
}

/** Schémas `export const XSchema = z.object({ ... })` -> { X: [champs] }. */
function extractZodObjectSchemas(content) {
  const result = {};
  const re = /export const (\w+Schema)\s*=\s*z\.object\(\s*\{/g;
  let match;
  while ((match = re.exec(content)) !== null) {
    const openIndex = content.indexOf('{', match.index + match[0].length - 1);
    const block = extractBracedBlock(content, openIndex);
    if (block !== null) result[match[1].replace(/Schema$/, '')] = topLevelFieldNames(block);
  }
  return result;
}

/** Interfaces `export interface X { ... }` -> { X: [champs] }. */
function extractInterfaces(content) {
  const result = {};
  const re = /export interface (\w+)\s*\{/g;
  let match;
  while ((match = re.exec(content)) !== null) {
    const openIndex = content.indexOf('{', match.index + match[0].length - 1);
    const block = extractBracedBlock(content, openIndex);
    if (block !== null) result[match[1]] = topLevelFieldNames(block);
  }
  return result;
}

function diffFields(label, backendFields, frontFields) {
  const issues = [];
  const frontSet = new Set(frontFields);
  const backendSet = new Set(backendFields);
  for (const field of backendFields) {
    if (!frontSet.has(field)) issues.push(`${label}: champ '${field}' présent dans le contrat backend mais absent du miroir front`);
  }
  for (const field of frontFields) {
    if (!backendSet.has(field)) issues.push(`${label}: champ '${field}' présent dans le miroir front mais absent du contrat backend`);
  }
  return issues;
}

/** Compare le contrat backend et le miroir front sous `root`. Retourne la liste des dérives. */
function checkMirror(root) {
  const backendPath = path.join(root, BACKEND_REL);
  const frontPath = path.join(root, FRONT_REL);
  let backendContent;
  let frontContent;
  try {
    backendContent = readFileSync(backendPath, 'utf8');
    frontContent = readFileSync(frontPath, 'utf8');
  } catch {
    return [`fichiers introuvables: ${BACKEND_REL} / ${FRONT_REL} sous ${root}`];
  }

  const issues = [];

  const backendValues = extractValuesConsts(backendContent);
  const frontValues = extractValuesConsts(frontContent);
  for (const name of Object.keys(backendValues)) {
    const front = frontValues[name];
    if (!front) {
      issues.push(`enum '${name}' absente du miroir front`);
      continue;
    }
    if (front.join('|') !== backendValues[name].join('|')) {
      issues.push(`enum '${name}' dérive: backend=[${backendValues[name].join(', ')}] front=[${front.join(', ')}]`);
    }
  }
  for (const name of Object.keys(frontValues)) {
    if (!backendValues[name]) issues.push(`enum '${name}' présente dans le miroir front mais absente du contrat backend`);
  }

  const backendSchemas = extractZodObjectSchemas(backendContent);
  const frontInterfaces = extractInterfaces(frontContent);
  for (const [name, fields] of Object.entries(backendSchemas)) {
    const frontFields = frontInterfaces[name];
    if (!frontFields) {
      issues.push(`interface '${name}' absente du miroir front (schéma backend '${name}Schema')`);
      continue;
    }
    issues.push(...diffFields(`interface '${name}'`, fields, frontFields));
  }

  return issues;
}

function main() {
  const args = process.argv.slice(2);
  const selfTest = args.includes('--self-test');
  const rootFlagIndex = args.indexOf('--root');
  const root = rootFlagIndex >= 0 ? path.resolve(args[rootFlagIndex + 1]) : path.resolve(process.cwd());

  if (selfTest) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-model-descriptor-mirror-'));
    try {
      const backendSrc = readFileSync(path.join(root, BACKEND_REL), 'utf8');
      const frontSrc = readFileSync(path.join(root, FRONT_REL), 'utf8');

      // Contrôle positif : copie conforme -> aucune dérive.
      const okRoot = path.join(tmp, 'ok');
      mkdirSync(path.join(okRoot, path.dirname(BACKEND_REL)), { recursive: true });
      mkdirSync(path.join(okRoot, path.dirname(FRONT_REL)), { recursive: true });
      writeFileSync(path.join(okRoot, BACKEND_REL), backendSrc);
      writeFileSync(path.join(okRoot, FRONT_REL), frontSrc);
      const okIssues = checkMirror(okRoot);
      if (okIssues.length > 0) {
        console.error(
          `[guard-model-descriptor-mirror] SELF-TEST FAILED (contrôle positif): dérives inattendues=${JSON.stringify(okIssues)}`,
        );
        process.exit(2);
      }

      // Dérive contrôlée : un champ renommé + une valeur d'enum retirée dans le miroir.
      const driftRoot = path.join(tmp, 'drift');
      mkdirSync(path.join(driftRoot, path.dirname(BACKEND_REL)), { recursive: true });
      mkdirSync(path.join(driftRoot, path.dirname(FRONT_REL)), { recursive: true });
      writeFileSync(path.join(driftRoot, BACKEND_REL), backendSrc);
      const driftedFront = frontSrc
        .replace('  reasoning: boolean;', '  reasoningX: boolean;')
        .replace("'curated', 'inferred', 'verified'", "'curated', 'inferred'");
      writeFileSync(path.join(driftRoot, FRONT_REL), driftedFront);
      const issues = checkMirror(driftRoot);
      const hasFieldDrift = issues.some((issue) => issue.includes('reasoning'));
      const hasEnumDrift = issues.some((issue) => issue.includes('PROVENANCE_VALUES'));
      if (issues.length > 0 && hasFieldDrift && hasEnumDrift) {
        console.log(`[guard-model-descriptor-mirror] SELF-TEST OK: dérives contrôlées détectées (${issues.join(' | ')}) -> exit 1 attendu`);
        process.exit(1);
      }
      console.error(`[guard-model-descriptor-mirror] SELF-TEST FAILED: dérives=${JSON.stringify(issues)}`);
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const issues = checkMirror(root);
  if (issues.length > 0) {
    console.error(`[guard-model-descriptor-mirror] FAIL: ${issues.length} dérive(s) entre ${BACKEND_REL} et ${FRONT_REL} :`);
    for (const issue of issues) {
      console.error(`  - ${issue}`);
    }
    console.error(
      "[guard-model-descriptor-mirror] Règle J9-LLM : tout changement de forme est fait d'abord dans le contrat backend, puis répercuté dans le miroir front.",
    );
    process.exit(1);
  }
  console.log('[guard-model-descriptor-mirror] PASS: miroir front aligné sur le contrat backend (enums *_VALUES + champs des interfaces).');
  process.exit(0);
}

main();
