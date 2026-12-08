# insight-00 — US-J10-00 : pourquoi un gate grep pour la terminologie (2026-12-08)

## §1 — Symptôme / risque adressé

ARC-1 classe en **risque critique n°1** la confusion `Workflow.isActive` = sélection d'espace de
travail vs déploiement. Le champ existe déjà avec la sémantique de sélection
(`selectWorkflow.usecase.ts`, `WorkflowRepository.updateMany({ isActive: false })`) ; le danger est
qu'un nouveau contrat (US-J10-01 et suivantes) le réutilise comme flag de déploiement — ce qui
casserait la règle « plusieurs workflows autonomes actifs simultanément ».

## §2 — Ce qui a été livré

- `Guides/Features/J10-RUNTIME/backlog/terminologie.md` : glossaire validé (workflow sélectionné /
  brouillon / release immuable+hash / déploiement `activeReleaseId` / run), mapping ancien→nouveau,
  vues Atelier/Supervision + règle de vue par défaut (3 cas), activation transactionnelle + arrêt
  gracieux/forcé + `missedRuns: skip|runOnce` (défaut `skip`), contrat de rétention (décision
  2026-12-08), note d'isolation J11-MEDIAS.
- `scripts/ci/guard-j10-terminology.mjs` + self-test + job CI `j10-terminology-gate` (ci.yml) +
  scripts `audit:gate:j10-terminology[:self-test]`.

## §3 — Leçons / règles pour les prochaines US

- **Un grep ne prouve pas la sémantique, il bloque la dérive** : le gate tolère `isActive` uniquement
  avec un vocabulaire de sélection explicite sur la ligne, et allowliste le seul miroir legacy
  (`workspaceSnapshot.contract.ts`). Toute nouvelle occurrence hors allowlist = FAIL.
- **La terminologie est un contrat** : les US-J10-01+ doivent utiliser les noms exacts du glossaire
  (`activeReleaseId`, `WorkflowDeployment.status`, `WorkflowCanvasView`) — un écart de vocabulaire
  fait échouer le gate et déclenche une revue architecte.
- Livraison conforme au process (insight-19 §3) : PR ouverte dès le premier push, CI verte constatée
  au head (`gh pr checks`) avant déclaration « livré », ≥1 fichier `insight/` déposé.

## §4 — Pour la prochaine US (US-J10-01)

Contrats purs `WorkflowRelease` / `WorkflowDeployment` / `WorkflowRun` à créer dans
`backend/src/domain/` **additif uniquement**, avec le vocabulaire de `terminologie.md` — le gate
`j10-terminology-gate` tourne déjà sur chaque PR.
