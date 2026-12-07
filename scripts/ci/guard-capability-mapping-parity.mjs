#!/usr/bin/env node
/**
 * guard-capability-mapping-parity — gate CI J9-LLM / US-J9-24 (insight-20 §1) :
 * vérifie que la table back du backfill
 * `DESCRIPTOR_CAPABILITY_TO_CAPABILITY_STRINGS`
 * (`backend/src/migrations/009_agent_capabilities_backfill.ts`) et la table front
 * `DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES` (`utils/llm/descriptorCapabilities.ts`)
 * couvrent EXACTEMENT les mêmes champs de `ModelCapabilities` (contrat
 * `backend/src/domain/llm/modelDescriptor.ts`) et dérivent les MÊMES valeurs
 * (ordre inclus — l'état persisté doit être identique à ce que le resolver
 * front dérive) :
 *
 *   1. champs : chaque côté déclare une entrée par champ de
 *      `ModelCapabilitiesSchema`, ni plus ni moins ;
 *   2. valeurs : pour chaque champ, la liste front (résolue via l'enum
 *      `LLMCapability` de `types.ts`) == la liste back (chaînes) ;
 *   3. profil conservateur : les deux côtés gardent `Chat` en tête et le
 *      repli `provenance === 'inferred'` -> ['Chat'] seul.
 *
 * Toute dérive = FAIL (exit 1). Usage :
 *   node scripts/ci/guard-capability-mapping-parity.mjs                # scan -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-capability-mapping-parity.mjs --root .       # racine explicite
 *   node scripts/ci/guard-capability-mapping-parity.mjs --self-test    # dérive contrôlée -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = dérive détectée (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const CONTRACT_REL = path.join('backend', 'src', 'domain', 'llm', 'modelDescriptor.ts');
const FRONT_REL = path.join('utils', 'llm', 'descriptorCapabilities.ts');
const BACK_REL = path.join('backend', 'src', 'migrations', '009_agent_capabilities_backfill.ts');
const ENUM_REL = 'types.ts';

const FRONT_TABLE = 'DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES';
const BACK_TABLE = 'DESCRIPTOR_CAPABILITY_TO_CAPABILITY_STRINGS';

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

/** Noms de champs de premier niveau d'un bloc `z.object({ ... })`. */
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

/** Champs de `ModelCapabilitiesSchema` (contrat backend). */
function extractContractCapabilityFields(content) {
  const re = /export const ModelCapabilitiesSchema\s*=\s*z\.object\(\s*\{/g;
  const match = re.exec(content);
  if (!match) return null;
  const openIndex = content.indexOf('{', match.index + match[0].length - 1);
  const block = extractBracedBlock(content, openIndex);
  return block === null ? null : topLevelFieldNames(block);
}

/** Valeurs de l'enum front `export enum LLMCapability { ... }` -> { Nom: 'valeur' }. */
function extractLlmCapabilityEnum(content) {
  const re = /export enum LLMCapability\s*\{/g;
  const match = re.exec(content);
  if (!match) return null;
  const openIndex = content.indexOf('{', match.index + match[0].length - 1);
  const block = extractBracedBlock(content, openIndex);
  if (block === null) return null;
  const result = {};
  for (const line of block.split('\n')) {
    const entry = /^\s*([A-Za-z_$][\w$]*)\s*=\s*'([^']+)'/.exec(line);
    if (entry) result[entry[1]] = entry[2];
  }
  return result;
}

/**
 * Entrées d'une table `export const <NAME> ... = { key: [valeurs], ... }`.
 * `resolveValue` transforme chaque élément brut (ex. `LLMCapability.Chat` ou `'Chat'`).
 * Retourne { nomTable: { champ: [valeurs] } } ou null si la table est absente.
 */
function extractMappingTable(content, tableName, resolveValue) {
  const re = new RegExp(`(?:export )?const ${tableName}\\b[^=]*=\\s*\\{`, 'g');
  const match = re.exec(content);
  if (!match) return null;
  const openIndex = content.indexOf('{', match.index + match[0].length - 1);
  const block = extractBracedBlock(content, openIndex);
  if (block === null) return null;
  const result = {};
  const entryRe = /^\s*([A-Za-z_$][\w$]*)\s*:\s*\[([^\]]*)\]/gm;
  let entry;
  while ((entry = entryRe.exec(block)) !== null) {
    const rawValues = entry[2]
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    result[entry[1]] = rawValues.map(resolveValue);
  }
  return result;
}

function diffKeys(label, referenceFields, table) {
  const issues = [];
  const tableSet = new Set(Object.keys(table));
  const refSet = new Set(referenceFields);
  for (const field of referenceFields) {
    if (!tableSet.has(field)) issues.push(`${label}: champ '${field}' de ModelCapabilities sans entrée dans la table`);
  }
  for (const field of Object.keys(table)) {
    if (!refSet.has(field)) issues.push(`${label}: entrée '${field}' absente de ModelCapabilities (champ retiré du contrat ?)`);
  }
  return issues;
}

/** Compare le contrat, la table front et la table back sous `root`. Retourne la liste des dérives. */
function checkParity(root) {
  const paths = {
    contract: path.join(root, CONTRACT_REL),
    front: path.join(root, FRONT_REL),
    back: path.join(root, BACK_REL),
    enum: path.join(root, ENUM_REL),
  };
  let contents;
  try {
    contents = Object.fromEntries(Object.entries(paths).map(([key, filePath]) => [key, readFileSync(filePath, 'utf8')]));
  } catch {
    return [`fichiers introuvables sous ${root} : ${CONTRACT_REL} / ${FRONT_REL} / ${BACK_REL} / ${ENUM_REL}`];
  }

  const issues = [];

  const contractFields = extractContractCapabilityFields(contents.contract);
  if (contractFields === null) return [`schéma ModelCapabilitiesSchema introuvable dans ${CONTRACT_REL}`];

  const enumValues = extractLlmCapabilityEnum(contents.enum);
  if (enumValues === null) return [`enum LLMCapability introuvable dans ${ENUM_REL}`];

  const frontTable = extractMappingTable(contents.front, FRONT_TABLE, (raw) => {
    const ref = /^LLMCapability\.([A-Za-z_$][\w$]*)$/.exec(raw);
    return ref ? (enumValues[ref[1]] ?? `<enum inconnu: ${raw}>`) : raw;
  });
  if (frontTable === null) return [`table ${FRONT_TABLE} introuvable dans ${FRONT_REL}`];

  const backTable = extractMappingTable(contents.back, BACK_TABLE, (raw) => {
    const literal = /^'([^']*)'$/.exec(raw);
    return literal ? literal[1] : raw;
  });
  if (backTable === null) return [`table ${BACK_TABLE} introuvable dans ${BACK_REL}`];

  issues.push(...diffKeys(`table front (${FRONT_REL})`, contractFields, frontTable));
  issues.push(...diffKeys(`table back (${BACK_REL})`, contractFields, backTable));

  for (const field of Object.keys(frontTable)) {
    if (!Object.hasOwn(backTable, field)) continue;
    const frontValues = frontTable[field];
    const backValues = backTable[field];
    if (frontValues.join('|') !== backValues.join('|')) {
      issues.push(
        `parité '${field}': front=[${frontValues.join(', ')}] back=[${backValues.join(', ')}] (le backfill doit persister exactement ce que le resolver front dérive)`,
      );
    }
  }

  // Profil conservateur : Chat toujours en tête + repli `inferred` -> ['Chat'] seul, des deux côtés.
  if (!/const capabilities: LLMCapability\[\] = \[LLMCapability\.Chat\]/.test(contents.front)) {
    issues.push(`front (${FRONT_REL}): le resolver doit garder [LLMCapability.Chat] en tête de llmCapabilitiesFromDescriptor`);
  }
  if (!/DEFAULT_AGENT_CAPABILITIES\s*=\s*\['Chat'\]/.test(contents.back)) {
    issues.push(`back (${BACK_REL}): DEFAULT_AGENT_CAPABILITIES doit rester ['Chat']`);
  }
  if (!contents.front.includes("provenance === 'inferred'")) {
    issues.push(`front (${FRONT_REL}): repli profil 'inferred' -> ['Chat'] seul absent`);
  }
  if (!contents.back.includes("provenance === 'inferred'")) {
    issues.push(`back (${BACK_REL}): repli profil 'inferred' -> ['Chat'] seul absent`);
  }

  return issues;
}

function main() {
  const args = process.argv.slice(2);
  const selfTest = args.includes('--self-test');
  const rootFlagIndex = args.indexOf('--root');
  const root = rootFlagIndex >= 0 ? path.resolve(args[rootFlagIndex + 1]) : path.resolve(process.cwd());

  if (selfTest) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-capability-mapping-parity-'));
    try {
      const files = {
        [CONTRACT_REL]: readFileSync(path.join(root, CONTRACT_REL), 'utf8'),
        [FRONT_REL]: readFileSync(path.join(root, FRONT_REL), 'utf8'),
        [BACK_REL]: readFileSync(path.join(root, BACK_REL), 'utf8'),
        [ENUM_REL]: readFileSync(path.join(root, ENUM_REL), 'utf8'),
      };
      const writeRoot = (target, overrides = {}) => {
        for (const [rel, content] of Object.entries(files)) {
          const filePath = path.join(target, rel);
          mkdirSync(path.dirname(filePath), { recursive: true });
          writeFileSync(filePath, overrides[rel] ?? content);
        }
      };

      // Contrôle positif : copies conformes -> aucune dérive.
      const okRoot = path.join(tmp, 'ok');
      writeRoot(okRoot);
      const okIssues = checkParity(okRoot);
      if (okIssues.length > 0) {
        console.error(
          `[guard-capability-mapping-parity] SELF-TEST FAILED (contrôle positif): dérives inattendues=${JSON.stringify(okIssues)}`,
        );
        process.exit(2);
      }

      // Dérive contrôlée : champ retiré du back + valeur back modifiée + champ retiré du front.
      const driftRoot = path.join(tmp, 'drift');
      writeRoot(driftRoot, {
        [BACK_REL]: files[BACK_REL].replace(/^\s*voiceInput: \[\],?\s*$/m, '').replace("streaming: ['Chat'],", "streaming: ['ChatX'],"),
        [FRONT_REL]: files[FRONT_REL].replace(/^\s*audio: \[\],?\s*$/m, ''),
      });
      const issues = checkParity(driftRoot);
      const hasMissingBackField = issues.some((issue) => issue.includes('voiceInput') && issue.includes('back'));
      const hasMissingFrontField = issues.some((issue) => issue.includes('audio') && issue.includes('front'));
      const hasValueDrift = issues.some((issue) => issue.includes("parité 'streaming'"));
      if (issues.length > 0 && hasMissingBackField && hasMissingFrontField && hasValueDrift) {
        console.log(
          `[guard-capability-mapping-parity] SELF-TEST OK: dérives contrôlées détectées (${issues.join(' | ')}) -> exit 1 attendu`,
        );
        process.exit(1);
      }
      console.error(`[guard-capability-mapping-parity] SELF-TEST FAILED: dérives=${JSON.stringify(issues)}`);
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const issues = checkParity(root);
  if (issues.length > 0) {
    console.error(`[guard-capability-mapping-parity] FAIL: ${issues.length} dérive(s) entre ${FRONT_REL} et ${BACK_REL} :`);
    for (const issue of issues) {
      console.error(`  - ${issue}`);
    }
    console.error(
      '[guard-capability-mapping-parity] Règle J9-LLM (insight-20 §1) : tout changement de champ ou de valeur du mapping descripteur->capabilities est fait dans les DEUX tables (front + backfill) dans la même PR.',
    );
    process.exit(1);
  }
  console.log(
    '[guard-capability-mapping-parity] PASS: tables front/back couvrent exactement les champs de ModelCapabilities avec des valeurs identiques.',
  );
  process.exit(0);
}

main();
