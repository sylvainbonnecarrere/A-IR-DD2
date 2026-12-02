# J9-LLM / insight — US-J9-01 : contrat pivot `ModelDescriptor` (pistes non bloquantes)

Auteur : `09-architecte-applicatif` (avec `03-backend`) — 2026-12-02, branche `feat/j9-llm-01`.

## Livré (bloquant US-J9-01, voir backlog §US-J9-01)

- `backend/src/domain/llm/modelDescriptor.ts` : schémas Zod + types + fonctions pures
  (`checkCompatibility`, `getDisabledParameters`, `isParameterVisible`, `getVisibleParameters`,
  `buildInferredDescriptor`). Ajout rétrocompatible : aucun fichier existant de `domain/llm/`
  modifié (`git status` = nouveaux fichiers uniquement).
- Miroir front `types/llm/modelDescriptor.types.ts` (types + helpers purs, **pas de Zod côté
  client** pour alléger le bundle).

## Pistes non bloquantes (avec owner)

| # | Piste | Owner | Statut |
|---|---|---|---|
| 1 | **Registre curaté** : les instances `ModelDescriptor` `provenance: 'curated'` n'ont pas encore de source. US-J9-02 (`ModelCatalogService`) devra décider : fichier versionné `backend/src/domain/llm/modelRegistry.curated.ts` vs collection Mongo dédiée. Recommandation : fichier versionné d'abord (revue de diff dans les PRs), migration Mongo si le catalogue grossit. | `03-backend` (US-J9-02) | OUVERT |
| 2 | **Sync miroir back/front** : `types/llm/modelDescriptor.types.ts` est aligné manuellement sur `modelDescriptor.ts`. Piste : petit script CI (`scripts/ci/`) qui vérifie que les `*_VALUES` et les champs d'interface correspondent (comparaison textuelle des clés), ou à défaut un test qui parse un fixture avec le schéma Zod back et le réinjecte dans les helpers front. | `04-cicd-installation` | OUVERT |
| 3 | **Piège `disables[]`** : `ParameterDefinitionSchema` exige `parameters: min(1)` — un `disables: [{ parameters: [] }]` fait échouer tout le parse du descripteur. Documenté ici pour ne pas retomber dessus dans le registre curaté (piste 1). | — | NOTÉ |
| 4 | `LLMExecutionConfigSchema` est déclarée `.partial()` : les défauts (`enableTools: true`, `enablePromptCaching: false`) ne s'appliquent pas quand la clé est absente (l'absence reste `undefined`). Si US-J9-04 a besoin des défauts effectifs, appliquer `.default()` au niveau champ sans `.partial()`, ou normaliser via `getDefaultConfig(descriptor)` (à écrire côté consommateur). | `03-backend` (US-J9-04) | OUVERT |

## Constats `fichier:ligne`

- `backend/src/domain/llm/modelDescriptor.ts:36` — `VisibleWhenConditionSchema.op` défaut `equals`.
- `backend/src/domain/llm/modelDescriptor.ts` `checkCompatibility` — règle `parameter-not-supported-by-model` : tout paramètre réglé doit être déclaré dans `supportedParameters` (sinon le descripteur ne sait pas le rendre).
- Aucun secret n'est typé ni sérialisé par ce contrat (zero-secret respecté, `anti-secret-scan.sh` exit 0).
