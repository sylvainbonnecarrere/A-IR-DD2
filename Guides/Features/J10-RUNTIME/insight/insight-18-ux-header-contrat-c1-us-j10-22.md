# insight-18 — Nettoyage UX en-tête Atelier/Supervision + champs optionnels C1 (US-J10-22)

Règles NOTÉES + pièges rencontrés en livrant B1/B2/B3 (front) et C1 (contrat/orchestrateur).

## B1 — Un seul jeu de commandes dans `WorkflowToolbar`

- Le flag `SHOW_RUN_CONTROLS` ne masquait que le bloc `RunControls` : les boutons V1
  `canCancel` / `canRelaunch` / `canResetAndRelaunch` restaient rendus à côté de
  `J10AtelierRunControls` (deux « Annuler », « Relancer » vs « Rejouer »).
  Retirés du rendu : `RunControls`, les trois boutons V1, le bouton historique V1
  (couvert par le panneau historique J10), `useRunCommandModals`, `WorkflowRunService`,
  `resolveRuntimeActionPolicy` et `handleExecute`/`validateWorkflow` devenus morts.
  Les routes V1 (`executeWorkflow`, `/retry`) et le service `runtimeActionPolicy`
  restent en place pour les autres usages (modales V2AgentNode/FullscreenChatModal) ;
  seule l'UI de cette barre est nettoyée. `useWorkflowRunSync` reste monté (pilote le
  polling du statut) mais `refresh` n'est plus consommé.
- Piège de test : les deux anciennes suites (`WorkflowToolbar.j7-13`,
  `WorkflowToolbar.runtime-gating`) testaient les boutons V1 → remplacées par
  `tests/components/WorkflowToolbar.j10-22.test.tsx` (régression : testids V1 absents,
  sélecteur de mode, vocabulaire, Tester idempotent).

## B2 — Sélecteur de mode nommé (Atelier / En direct / Historique)

- Le mode existait dans `useCanvasViewStore` (`atelier` | `supervision`) mais n'était
  jamais affiché. `CanvasModeSelector` dérive le mode affiché de `viewMode` +
  `activeRunId` (overlay) : `atelier` → Atelier (bleu), `supervision` sans run →
  En direct (vert, release active), `supervision` + run sélectionné → Historique (gris).
  Couleur = bandeau `border-t-2` + pastille + segment actif ; `data-mode` + testids par mode.
- Atelier / En direct sont commutables via `setViewMode` (sûr, #19) ; « En direct »
  efface aussi le run sélectionné (`setActiveRunId(null)`). Historique s'atteint en
  cliquant un run dans l'historique → segment non cliquable (indicateur).

## B3 — Vocabulaire unique (i18n)

- « Lancer » → **« Tester »** (`workflow.j10.tester`), « Rejouer » →
  **« Reprendre depuis l'échec »** (run failed/timed_out) ou **« Rejouer à l'identique »**
  (autre terminal — même snapshot figé + mêmes entrées, garanti #128 C4).
  Clés ajoutées dans les 6 locales (fr/en/de/es/pt/ua) sinon `t` retombe sur la clé
  avec un `console.warn` (DoD 0 erreur console). Les testids (`j10-launch-button`…)
  sont inchangés : les tests existants ne cassent pas.

## C1 — Champs contrat optionnels, hash stable

- Règle hash stable : champs **optionnels SANS défaut zod** — `stableStringify` ignore
  `undefined`, donc un snapshot existant sans les champs re-parse à l'identique et
  son `contentHash` est inchangé (testé explicitement, US-J10-14 #4 couvrait déjà le
  pattern pour `kind`).
- `ArtifactRefSchema` a été remonté AVANT `ReleaseSnapshotSchema` (référence du champ
  `inputs`) — TDZ sinon au chargement du module.
- `startNodeId` est typé `ReleaseObjectIdSchema` (les `nodeId` de snapshot sont des
  `ObjectId` hex — `releaseSnapshotBuilder` : `node._id.toHexString()`) + superRefine
  « doit référencer un nœud existant ». `enabled` (booléen optionnel) est sur le nœud ;
  `inputs`/`inputSource` ('live'|'pinned'|'injected') sur le snapshot.
- Ne pas confondre : `enabled` (conception, dans la release) ≠ `armed` (exécution,
  déploiement/trigger, US-J10-08) ≠ `breakpoint` (Atelier seul, exclu release + hash).

## Orchestrateur — consommation de C1

- `graphDefFromSnapshot` propage `startNodeId` + `enabled` ; `truncateGraphToStartNode`
  tronque le graphe au seul nœud (« exécuter ce nœud » = sous-graphe d'un nœud),
  `START_NODE_NOT_FOUND` → run failed `protocol` si inconnu (jamais de throw).
- `enabled: false` → nœud **passe-plat** : `skipped` d'emblée (jamais exécuté) ;
  les nœuds aval sans autre arête entrante active tombent en `skipped` via la logique
  existante (aucune arête entrante active) — aucun changement de la boucle worker.
