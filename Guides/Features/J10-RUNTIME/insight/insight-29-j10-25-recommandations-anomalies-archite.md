# Insight-29 — US-J10-25 : recommandations et anomalies détectées hors périmètre (pour @09)

> Constats faits pendant US-J10-25 (audit + multi-workflow) — **hors périmètre de
> l'US**, soumis à l'arbitrage @09. À traiter en US dédiée ou à arbitrer.

## A1 — ⚠️ Anomalie : suppression de run possible en vue Supervision read-only (US-J10-23)

Dans `J10AtelierRunControls.tsx`, les actions de run sont gardées par readOnly
(`{!readOnly && ...}` : Tester, Annuler, Rejouer — lignes ~308/322/335), MAIS le
bouton de suppression `j10-run-delete-<runId>` (ligne ~397) et son handler
`handleDeleteRun` (ligne ~228) **n'ont AUCUN garde readOnly**. Or le panneau
historique s'affiche dès que `resolveCanvasDisplayMode` retourne `'history'` —
ce qui inclut la vue **Supervision avec un run sélectionné** (`activeRunId` posé).

Conséquence : un utilisateur en vue Supervision read-only voit le panneau
historique avec des boutons 🗑 **actifs** — la suppression d'un run y est possible,
incohérent avec la règle « Supervision read-only » (US-J10-09 #20) appliquée aux
autres actions. Le backend n'a pas de concept de mode canvas (c'est une règle UI).

**Proposition** : gate `{!readOnly && ...}` sur le bouton 🗑 + early-return readOnly
dans `handleDeleteRun`, avec test composant (bouton masqué en Supervision
read-only, visible en Atelier/Historique).

## A2 — Overlays absolus dans la bande droite de la carte : risque systémique d'interception

Détecté deux fois pendant cette US (causes racines confirmées par Playwright
« intercepts pointer events ») : un panneau `absolute` dans la bande droite de la
carte recouvre des éléments cliquables et bloque les clics E2E (bouton de
désactivation du parcours Gate 1, bouton d'artefact US-J10-19). La règle est notée
dans insight-28, mais le **panneau historique des runs existant**
(`j10-runs-history-panel`, `absolute right-4 top-12`) est dans la MÊME zone à
risque — il n'a pas encore intercepté parce que les tests ne cliquent pas sous
lui, mais tout panneau futur doit suivre le pattern « section repliable dans le
flux » (repliée par défaut), jamais d'overlay absolu ajouté.

**Proposition** : règle d'architecture à entériner par @09 — aucun nouvel
overlay absolu dans la carte ; les panneaux secondaires sont des sections
dans le flux des panneaux existants.

## A3 — Observation CI : job Hygiene Gate affamé par les jobs E2E longs

Pendant US-J10-25, le job **Hygiene Gate** est resté en file d'attente ~10 min
pendant que les jobs E2E longs (Gate 1 Parcours ~4-5 min, Phase 3 ~5 min)
saturaient les runners, puis le run CI a été **annulé en vol** à 21:42 sans que
le job n'exécute aucun check (annulation infrastructure, pas un échec de check —
`npm run hygiene` vert en local). Le token GitHub App ne permet pas de relancer
les jobs (« Resource not accessible by integration »).

**Proposition** : revue ops CI — ordre/dépendance des jobs (Hygiene Gate en
prérequis des jobs E2E), ou timeout de file d'attente — pour éviter les annulations
en vol qui bloquent la PR sans preuve de check.

## A4 — Gap de typage : `instanceId` absent du type `V2WorkflowNode['data']`

`GET /api/workflows/:id/v2/graph` retourne `data.instanceId` sur les nœuds agent
(`toReactFlowNode`), mais le type `V2WorkflowNode['data']` (types.ts) ne le
déclare PAS — le helper de fusion US-J10-24 le lit via une intersection de type
locale. Tout code futur qui lit `data.instanceId` devra refaire ce contournement.

**Proposition** : déclarer `instanceId?: string` dans `V2WorkflowNode['data']`
(additif, sans effet runtime).

## A5 — Incohérence d'exposition du journal d'audit : borné vs non borné

Le nouveau `GET /deployments/audit` est borné (défaut 50, max 100) mais le
`GET /deployments` historique expose le journal **non borné** (`audit: [...]`).
Choix fait pour la non-régrégation, mais les deux routes exposent la même
donnée avec des contrats différents.

**Proposition** : arbitrer — conserver les deux (compatibilité) ou déprécier
l'exposé non borné de `GET /deployments` au profit de la route dédiée.
