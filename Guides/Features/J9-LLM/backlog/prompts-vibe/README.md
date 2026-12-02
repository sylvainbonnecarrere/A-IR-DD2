# Prompts Vibe — J9-LLM

Un prompt par US, prêt à copier-coller dans une session Vibe. Chaque prompt est autonome : contexte
(à lire), branche `feat/j9-llm-XX` depuis `main` à jour, un commit par US/wave, PR vers `main` (draft),
validations à rejouer, et **rapport obligatoire en fin d'US** : `État d'avancement` + bloc
`Handoff US-J9-XX` dans `backlog/j9-llm-backlog.md`, pistes dans `../insight/`, incidents dans
`../erreurs/`. Règle reprise de J8-SEC : avant chaque merge, les nouveaux `insight/*.md` sont évalués
et consignés au §10 du backlog.

## Prompts prêts

- `us-j9-00.prompt.md` — quick wins bloquants avant J10 (sandbox `none`/`restricted` par outil via
  egress filtré + cap-drop/non-root/RO/limites, `express.json` par route, `TaskLeaseService` Map) —
  agents `@02-securite` + `@03-backend` + `@04-cicd-installation`, branche `feat/j9-llm-00`.
- `us-j9-01.prompt.md` — contrat pivot `ModelDescriptor` + règles de compatibilité — agents
  `@09-architecte-applicatif` + `@03-backend`, branche `feat/j9-llm-01`. ✅ **livré et mergé (PR #61)**.
- `us-j9-02.prompt.md` — `ModelCatalogService` hybride + `GET /api/llm/models` + `legacyAliases` +
  registre curaté versionné + script CI miroir — agents `@03-backend` + `@13-providers-llm` +
  `@04-cicd-installation`, branche `feat/j9-llm-02`.
- `us-j9-03…10.prompt.md` — à rédiger au lancement de chaque US (même modèle).

## Organisation du parallélisme

- **En parallèle dès maintenant** : US-J9-00 ∥ US-J9-02 (US-J9-01 mergée ✅ ; fichiers disjoints :
  sandbox/CI vs catalogue `domain/llm/` + routes). Branches `feat/j9-llm-00` et `feat/j9-llm-02`
  partant du même `main`.
- **Cœur séquentiel strict** : 00 → 01 → 02 → 03 → 04 → 05. Chaque branche suivante repart du
  `main` à jour (rebase avant merge).
- **Après le cœur, en parallèle** : US-J9-06/07 (adapters, `@13-providers-llm`), US-J9-08/09/10 (UI,
  `@06-frontend`) — zones disjointes (`services/llm/adapters/` vs `components/llm/` + écrans).
- **Règle de conflit** : si deux US parallèles touchent le même fichier (ex. `package.json`,
  `AGENTS.md`, docs centrales), le premier PR mergé gagne ; l'autre rebase sur `main` et résout en
  gardant les deux contenus. Jamais de force-push sur une branche de PR partagée.
- **Merge** : un merge commit par PR (`--no-ff`), message « Merge PR #N: … » ; la revue (CI + diff +
  insights §10) est faite avant chaque merge.
