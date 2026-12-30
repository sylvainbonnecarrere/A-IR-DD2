---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Recommandations — agent documentation J1-docs (fin de phase P3, 2026-12-30)

## Livré (cette PR)

**23 fichiers `docs/` créés** (documentation utilisateur, français d'abord) :
- `index.md` (portail), `installation.md` (3 parcours : A « bientôt », B pas à pas Windows/macOS/Linux avec vérifications + résultat attendu + erreurs probables, C renvoi runbooks), `premier-workflow.md` (tutoriel 10 min), `modes-execution.md` (3 modes + badge runtime), `glossaire.md` (vocabulaire i18n vérifié + règle « sélectionner ≠ déployer »), `depannage.md` (6 erreurs réelles vérifiées dans le code), `monitoring-live.md` (2 onglets vérifiés code — Jalon 4 livré sur main), `fonctionnalites/` (10 pages + index, format audit), `cas-usage/` (3 scénarios + index), `assets/README.md` (conventions P4 + inventaire des 6 captures propriétaire).
- **Liens README activés** (README.md + README.fr.md pointent désormais vers `docs/`).
- **Vérification liens** : script de contrôle — **90 liens internes vérifiés, 0 cassé**.

## Faits re-vérifiés sur main (2026-12-30, head `5d5993ff`)

- Jalon 4 **livré** : `BosMonitoringLivePage.tsx` (2 onglets `overview`/`nodes`, route `/bos/monitoring-live`), `J10NodeIoPreview.tsx`.
- Jalon 5/E5 **validé** (PR #188 mergée, replay WF-01…13 = 13/13).
- `/api/health` + `/api/health/ready` (`server.ts:227/246`) ; `RUNTIME_NOT_WIRED` (usecase + route deployments) ; 3 modes runtime (`backend/.env.example`) ; labels i18n (Atelier, Snapshot, Historique des runs, Rejouer à l'identique…) ; 11 fonctions natives `backend/python/native/`.

## Points « À VÉRIFIER » laissés explicitement dans les pages (à traiter)

1. **Parcours B non exécuté sur installation propre** — `docs/installation.md` §7 attend date/exécuteur/**durée** (@08 ou propriétaire). Bloquant pour le critère d'acceptation « installation sans aide ».
2. **3 cas d'usage non exécutés** — marqués À VÉRIFIER (seules des preuves E2E partielles webhook existent).
3. **Clics UI exacts** (liaison de nodes, instanciation, boutons Approuver/Refuser, libellés badge runtime, URL webhook) — à rejouer à l'écran et aligner.
4. **Captures** : P4 en pause (arbitrage n°4) — emplacements signalés, conventions dans `docs/assets/README.md`.

## Reste à faire / ordre proposé

1. **Exécuter le parcours B** + les 3 cas d'usage (propriétaire/@08) et lever les « À VÉRIFIER » — peut se faire en PR de suivi docs-only.
2. **P5** (handoff prêt) : rangement `Guides/` en 2 étapes validées — (a) index + archivage des 22 historiques (liste à valider par le propriétaire avant `git mv`), (b) déplacements par sujet + références mortes `Guides/WIP/*` + 7 chemins protégés + contrôle des liens CI. Corriger au passage `Guides/README.md` (« 5 langues » → 6) et les liens runbooks de `docs/installation.md` parcours C après déplacement.
3. **P6** : gouvernance `AGENTS.md` additive (règle P6 n°2 validée à application immédiate).
4. **P4** : réactivable sur décision propriétaire (arbitrage n°4) — conventions déjà écrites dans `docs/assets/README.md`.

## Risques signalés

- Les pages décrivent des écrans **en évolution** (use-cases triggers à venir avant J11) : re-vérifier à chaque jalon (règle P6 n°3).
- `docs/installation.md` parcours C pointe des runbooks `Guides/` qui **bougeront en P5** — liens à mettre à jour dans la même PR P5.
