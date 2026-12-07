# insight-20 — Backfill `capabilities` (US-J9-17, 2026-12-07)

## §1 — Ce qui a été livré

Script de backfill idempotent `backend/src/migrations/009_agent_capabilities_backfill.ts`
(`npm run migrate:agent-capabilities`) : pour chaque `agent_prototypes` / `agent_instances` sans
`capabilities` persistées, dérivation depuis le descripteur curaté du modèle référencé
(résolution d'alias `legacy_model_aliases` incluse, ex. `gpt-4o` → `gpt-5`), réservée aux
**providers actifs** (`llm_configs.enabled: true`). `$set: { capabilities }` seul — jamais de
suppression, `customizedFields` inchangé, log par document migré (ids uniquement).

## §2 — Pièges / leçons

1. **Le mapping descripteur → chaînes `capabilities` est un MIROIR back de
   `utils/llm/descriptorCapabilities.ts`** (front). Deux tables séparées = risque de drift : le
   backfill doit persister exactement ce que le resolver front dérive (`Chat` en tête, profil
   `inferred` → `['Chat']` seul), sinon l'état persisté divergerait du runtime. Piste : un gate CI
   de parité back/front sur cette table (comme le miroir contrat existant, insight-09 §2).
2. **« Provider actif » = `llm_configs.enabled: true` pour (userId, provider)** : provider
   désactivé/local/inconnu → aucune écriture, le doc reste sans `capabilities` et le resolver
   runtime garde son repli (`descripteur ?? ['Chat']`). Ne PAS écrire `['Chat']` à la place :
   cela figerait une valeur là où le resolver aurait pu dériver mieux au prochain changement
   de modèle.
3. **Champ absent OU tableau vide** = « sans capabilities persistées » : les anciens documents
   (avant US-J9-12/13/14) n'ont pas le champ ; les créations Mongoose intermédiaires laissent `[]`
   (default des tableaux). Les deux sont traités, la route de création garantit de toute façon
   `['Chat', …]` donc un `[]` persistant ne peut pas être un choix utilisateur.
4. **Round-trip Mongo obligatoire** (incident 2026-12-07) : `capabilities` existe bien dans les
   deux schémas Mongoose ; le test relit via `AgentPrototype.findById` / `AgentInstance.findById`
   après backfill. Sandbox sans mongod : suite rejouée en CI (`backend-tests-mongo`), la logique
   pure a été vérifiée hors Mongo (`tsc` + exécution directe des fonctions pures).
5. **Idempotence par resélection** : le filtre `$or: [{$exists: false}, null, {$size: 0}]` rend le
   second run à 0 écriture sans table de checkpoint — rejouable sans effet de bord, conforme au
   runbook `Guides/Features/J9-LLM/runbook-migrations.md`.

## §3 — Pour la prochaine US

- US-J9-20 (Bedrock/Ergo) : si de nouveaux champs `ModelCapabilities` sont ajoutés (US-J9-12 en
  a ajouté 8), la table miroir du backfill ET le test d'exhaustivité front
  (`tests/unitaires/descriptorCapabilities.test.ts`) doivent être mis à jour dans la même PR.
- Campagne QA : rejouer `npm run migrate:agent-capabilities` sur un dump du compte
  `testATtest.fr`, vérifier prototypes/instances migrés + workflows intacts (runbook § recette).
