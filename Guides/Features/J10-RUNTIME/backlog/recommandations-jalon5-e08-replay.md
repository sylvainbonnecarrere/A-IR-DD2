# Recommandations — US-J10-E08 (Jalon 5 / E5, replay global WF-01…WF-13)

**Branche :** `vibe/jalon5-e08-replay-wf` · **Date :** session E5.
**Périmètre :** spec E2E + job CI + docs uniquement (lecture seule du code applicatif).

## 1. Risques restants

1. **Couverture E2E partielle WF-03/WF-04** : le scénario complet « modification de node → dirty → debounce auto-save → loader/toast » n'est pas automatisé en E2E. Le replay prouve le contrat de mode (auto → `workflow-save-indicator`) et la chaîne d'erreur (500 mockée → toast rouge + `isDirty` maintenu). Risque : une régression du déclenchement du debounce sur changement de nodes/edges ne serait pas attrapée en E2E.
2. **WF-07/WF-08 seedés en Mongo** : les états `published_partial` / `publish_failed` sont injectés directement en base (runtime stub CI). Le parcours réel publication → état partial/failed avec triggers n'est prouvé qu'en mode **wired** (Gate 1 / Gate 2), pas dans le job replay.
3. **WF-02 ne dépend pas du statut de save** : l'assertion porte sur l'émission de la requête PUT au clic, pas sur le toast vert conditionné à un 200 (le backend peut refuser un graphe vide).
4. **Playwright local Windows inutilisable** : aucun test E2E n'a été exécuté en local — toute la preuve repose sur la CI Linux. Le backend dev local était arrêté pendant la session (sonde API impossible).
5. **Job replay non dupliqué dans Phase 3** : `EZIM.Jalon5.replay-global` est exclu du projet `chromium` (`testIgnore`) ; la preuve globale vit uniquement dans `j10-e2e-wf-replay-global` (qui tourne à chaque CI — aucun signal perdu, mais la durée Phase 3 n'a pas été alourdie).
6. **Piste de bug applicatif détectée (hors scope E08, lecture seule)** : `WorkflowSaveButton` lit `saveMode` depuis `useWorkflowSaveStore` (initialisé au montage depuis `localStorage['guest_save_mode']`) ; la préférence API `PUT /api/user-settings` alimente `useSaveModeStore` (SettingsModal) et `useWorkflowSaveStore.setSaveMode` n'a **aucun caller** → le mode du bouton S ne se synchronise pas en live avec la préférence utilisateur (il faut recharger pour que le rendu suive le mode persisté en localStorage). À investiguer par @06/@18.

## 2. Suites proposées (hors scope de ce lot)

1. **Tests unitaires du hook `useAutoSave`** (aucun test unitaire actuel sur le hook) : dirty sur changement nodes/edges → debounce → `performSave` ; erreur → `data-state="error"` + `isDirty` maintenu. Couvrirait le risque n°1.
2. **E2E auto-save complet** : créer un node via l'UI (palette), modifier, observer loader orange → vert + toasts dédupliqués (WF-03 complet) et route mock 500 en mode auto (WF-04 complet avec `data-state="error"`).
3. **E2E wired pour WF-07/WF-08** : publication réelle avec un trigger en erreur (partial) et échec total avec v1 active conservée — dans un projet Playwright `wired` + faux provider LLM (pattern Gate 1).
4. **Tests backend du seed** : vérifier que `resolveLifecycleState` retourne bien le champ persisté pour les 6 états (déjà couvert partiellement par `workflowLifecycle.contract.test.ts`).

## 3. Ordre proposé avant J11-MEDIAS

1. **CI verte au head** de la PR E08 (job `j10-e2e-wf-replay-global` 13/13 + non-régression Phase 3 / Gate 1 / Gate 2 / anti-leak / zero-secret).
2. **Verdict @09 E5** sur `GATE-JALON-5-VALIDATION.md` (tableau de couverture §2).
3. **Solder les arbitrages en attente** : annexe A transcript brut (`GET /runs/:runId`, @03, PR séparée), revue @02 de l'amendement plafonds zero-secret, arbitrage L purge snapshots (@16).
4. **Uniquement après verdict @09** : ouvrir J11-MEDIAS (prompt de handoff `backlog/prompts-vibe/us-ezim-jalon5-verdict-e5-j11.prompt.md`).
