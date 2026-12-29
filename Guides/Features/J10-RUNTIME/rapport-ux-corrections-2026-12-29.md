# Rapport — Corrections UX (carte workflow, Gérer ses workflows, COM/TIM) et Jalon 2 (2026-12-29)

**Statut : tous les points du backlog sont résolus et livrés, CI verte sur les deux PR.** Rien n'a été transmis à l'architecte (@09) à ce stade.

## 1. Livraisons

| PR | Branche | Contenu | CI |
|---|---|---|---|
| **#172** (draft) | `vibe/jalon2-cycle-vie` | **Jalon 2** : cycle de vie 6 états (US-J10-E01/E02/E05/E11), bouton `S` + `flushBeforePublish`, cartes Gestion, fix seuil Mongo local/prod, insights §10 (insight-41/42/43) | **35/36 SUCCESS, 0 échec** |
| **#173** (draft) | `vibe/ux-corrections-carte-gestion` | **Lot UX** : points C1-C9 (carte workflow + nodes), G1-G3 (Gérer ses workflows), T1-T3 (COM/TIM) | **35/36 SUCCESS, 0 échec** |

Référentiel : `Guides/Features/J10-RUNTIME/audit-etats-header-snapshots-monitoring-airdd2-v3.md` (Jalon 2) et `Guides/Features/J10-RUNTIME/backlog/ux-corrections-carte-gestion-com-tim-2026-12-29.md` (lot UX, avec décisions actées).

## 2. Points résolus — lot UX (PR #173)

### Carte du workflow (C1-C9)
- **C1** : ordre visuel du header verrouillé (`flex-nowrap`) — actions à gauche, triplet à droite.
- **C2** : triplet **Atelier | Publication | Historique** — titre fixe « Publication » sur le trigger (plus de duplication « Atelier »).
- **C3** : Atelier **sans sous-menu**, diode discrète **verte si mode Atelier, grise sinon**.
- **C4** : Publication = sous-menu avec **bloc de statut en tête** (À publier / Publication en cours / Publié / Publié-partiel à vérifier / En erreur / Inactif), ouverture possible en `publishing`.
- **C5** : Historique = **dropdown** avec **bouton Snapshot** en haut (crée une release immuable via `flushSave` + `createRelease` en mode Atelier — choix documenté, insight-44). Le bouton launch run est **relocalisé** dans le toolbar (régression C3 corrigée).
- **C6** : handles du node trigger alignés sur les agents (`top: -8`), **IDs conservés** (pas de migration d'edges).
- **C7** : header complet sur le node trigger — **modale d'édition** (`TriggerEditModal`), **suppression avec confirmation**, **minimize/restore**.
- **C8** : position du trigger **persistée après drag** via `PUT /v2/nodes/:nodeId` (causes : early-return sans `agentInstance` corrigé).
- **C9** : **vrai `fitView` au montage/retour** sur le workflow (`viewportFitHistory` neutralisé) — recentrage après navigation.

### Gérer vos workflows (G1-G3)
- **G1** : bloc **« Triggers J10 » retiré** (les triggers sont gérés par TIM) + test de régression + règle dans `Guides/UX/APP_DESIGN.md`.
- **G2** : **onglets sous le header** — **Mes workflows** (défaut) / **Supervision** (`LlmUsagePanel` Usage LLM 30 jours, montage conditionnel), style PHIL, règle UX documentée.
- **G3** : cartes **conformes aux états de la carte workflow** — diode discrète (Publié / En cours de publication / En erreur / Désactivé) et bouton **Publier** ou **Désactiver** selon l'état, en réutilisant le contrat de cycle de vie (WF-05 préservé, Publier ≠ Activer).

### Pages COM / TIM (T1-T3)
- **T1-T2** : `ComApiPage`/`ComDatabasesPage` **refondues en pages simples** — blocs créés par l'utilisateur (état local, vide au départ), **Modifier/Supprimer dans le header** de chaque bloc, création/édition **exclusivement en modales** (`ApiConnectionFormModal`, `DatabaseConnectionFormModal`, modèle ARCHI). Éditeur HTTP/visualiseur POC non conservés (décision actée).
- **T3** : `/tim/triggers` = **J10 uniquement** (formulaire V1 local supprimé) avec gestion triggers/webhooks ; `/tim/scheduling` = **CRON uniquement**, acquis Jalon 1 préservés. **Aucune spec E2E ne référençait le V1 ou les pages COM refondues.**

## 3. Décisions utilisateur actées (lot T)
1. COM : **local POC + US backend séparée** (pas de backend connexions créé dans ce lot).
2. TIM : **J10 uniquement** (suppression du V1 local).
3. COM : **pages simples + modales** (éditeur POC non conservé).

## 4. Points reportés / affinements (non bloquants)
- **C5** : le contrat v3 des snapshots (origines `published`/`manual`/`pre_restore`) sera affiné au **Jalon 3** (snapshots unifiés) — insight-44.
- **Persistance backend COM** : US séparée à planifier (aucune route backend n'existe pour les connexions).
- **ComConnectionsPage** : hors périmètre (non montée par le routeur actif).

## 5. Vérifications
- **CI PR #172 et PR #173 : 35/36 SUCCESS chacun, 0 échec** (Phase 3 E2E WF-01…WF-08, Gate 1 Parcours, Gate 2 Preuve, Hygiene Gate, Backend Tests With Mongo, Semi-E2E anti-leak).
- Local : `tsc` (2 configs), ESLint 0 warning, Prettier OK, **jest 186 suites / 1354 tests verts**.
- Insights §10 livrés : insight-41/42/43 (Jalon 2), insight-44 (C5/C7).

## 6. Prochaines étapes
1. **Validation de la gate Jalon 2 par @09** puis **merge des PR #172 et #173 sur autorisation utilisateur** (jamais de merge direct sur `main`).
2. **Jalon 3** (snapshots unifiés, `Historique` dans le flux — WF-10) puis **Jalon 4** (BOS → Monitoring Live — WF-11/12).
3. **Replay global WF-01…WF-13 / US-J10-E08** avant **J11-MEDIAS**.
4. US backend COM (persistance des connexions) à planifier séparément.

## 7. Prompt mis à jour (reprise / validation)

```text
Reprise A-IR-DD2 — Jalon 2 + lot UX corrigé (2026-12-29).

État : PR #172 (Jalon 2 cycle de vie 6 états + fix Mongo) et PR #173 (lot UX
C1-C9 carte workflow/nodes, G1-G3 Gérer ses workflows, T1-T3 COM/TIM) sont
toutes deux drafts avec CI verte 35/36. Rapport : Guides/Features/J10-RUNTIME/
rapport-ux-corrections-2026-12-29.md ; backlog : …/backlog/ux-corrections-
carte-gestion-com-tim-2026-12-29.md.

Demandes :
1. @09 : valider la gate Jalon 2 (WF-02…WF-08, arbitrages F–I actés).
2. Utilisateur : autoriser le merge des PR #172 puis #173 (jamais de push direct
   sur main), puis enchaîner Jalon 3 (WF-10 snapshots) et Jalon 4 (WF-11/12
   Monitoring Live), avec replay global WF-01…WF-13 avant J11-MEDIAS.
3. Planifier l'US backend COM (persistance des connexions API/BDD) et l'affinement
   du contrat snapshots v3 au Jalon 3 (insight-44).

Contraintes : zero-secret intact, Publier ≠ Activer (G1-02), non-régression des
gates à chaque jalon, commits conventionnels + insights §10, CI verte avant merge.
```
