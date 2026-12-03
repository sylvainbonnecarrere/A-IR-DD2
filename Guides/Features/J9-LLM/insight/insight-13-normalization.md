# J9-LLM / insight — US-J9-04 : normalisation `normalizeRequest` jamais silencieuse (pistes non bloquantes)

Auteur : `13-providers-llm` (lead) + `03-backend` + `05-testeur-domaine` — 2026-12-03, branche `feat/j9-llm-04`.

## Livré (bloquant US-J9-04, voir backlog §US-J9-04)

- Contrat pur `backend/src/domain/llm/normalization.contract.ts` : `NormalizationAdjustmentSchema`,
  `normalizeExecutionConfig`, `normalizeUnifiedRequest`, `getDefaultConfig`, `validateCompatibility`
  (draft tolérant / release strict).
- Chunk SSE `normalization_adjustments` (ajout rétrocompatible), `normalizeRequest?` optionnel sur
  `ILLMProviderAdapter`, appelé en tête de chaque `streamChat` avant l'appel HTTP ; ajustements
  loggés (champs + règles, sans valeur ni secret) puis émis en 1er chunk ; proxy les remonte
  (SSE + métadonnée `normalizationAdjustments` en `stream:false`).
- Règle conservatrice : modèle `provenance: 'inferred'` = aucun ajustement → golden US-SEC-04
  byte-identiques.

## Pistes non bloquantes (avec owner)

| # | Piste | Owner | Statut |
|---|---|---|---|
| 1 | `gpt-5` déclare `reasoningEffort` avec `disables: [{ parameters: ['temperature'] }]` **sans `when`** : `getDisabledParameters` retire donc `temperature` même à `reasoningEffort: 'none'`, alors que `checkCompatibility` traite `'none'` comme non-reasoning. Affiner le registre curaté (`when` excluant `'none'`) ou harmoniser les deux règles côté `modelDescriptor.ts` (+ miroir front + gate). | `13-providers-llm` (registre curaté) | LIVRÉ US-J9-05 (registre curaté : `when` explicite low/medium/high) |
| 2 | `resolveModelDescriptor(providerId, modelId)` est synchrone et sans I/O : les `legacyAliases` Mongo (US-J9-02) ne sont pas résolus avant le fallback `inferred` → un vieux workflow `gpt-4o`/`claude-3-5-sonnet` n'est pas normalisé. Piste : résoudre l'alias (lecture Mongo, scoping userId) côté proxy avant l'appel adapter, ou élargir le registre curaté. | `03-backend` (US-J9-05) | LIVRÉ US-J9-05 (résolution alias côté proxy + chunk `legacy-alias-resolved`) |
| 3 | Le flag « ajusté » dans le run (tâche background futur Tim) n'est pour l'instant qu'un log avec `runId` côté proxy — la persistance du flag appartient à J10-RUNTIME (modèle de run). | `03-backend` (J10) | OUVERT |
| 4 | Le toast front US-J9-04 signale chaque ajustement (fermer = accepter) mais l'action « corriger » pointe textuellement vers la config LLM du nœud ; la bannière dédiée avec actions accepter/corriger se branche sur `<LLMConfigForm />` (US-J9-08). | `06-frontend` (US-J9-08) | OUVERT |

## Constats `fichier:ligne`

- `backend/src/domain/llm/normalization.contract.ts` — `normalizeUnifiedRequest` : branche
  `provenance === 'inferred'` → pass-through (protection des goldens et règle conservatrice).
- Les valeurs des ajustements (`previousValue`/`newValue`) sont des valeurs de configuration
  (jamais un secret) ; les logs ne prennent que champ + règle (`llmOrchestrationProxy.ts`,
  adapters) — `anti-secret-scan.sh` exit 0.
