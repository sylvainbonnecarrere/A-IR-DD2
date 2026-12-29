# US-J10-E06 — Unification des snapshots (`published` / `manual` / `pre_restore` / `run`) (audit v3 §5, §7) — Jalon 3

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §5, §7 (`WorkflowSnapshot`, `SnapshotOrigin`), §8 (`WF-10`), §9 (`P10` validé pour le rendu, US-J10-E12).
**Jalon :** 3 — Snapshots unifiés. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`. **Prérequis :** gate Jalon 2 validée.

## 1. Décision et objectif

- **Problème réel prouvé** (v3 §1.4) : les snapshots sont créés à chaque lancement de run, ce qui **encombre l'onglet `Historique`**.
- **Objectif mesurable** (`WF-10`) :
  1. **Masquage des snapshots techniques de runs** : persistés côté MongoDB pour la reproductibilité et le contrôle d'intégrité (`RUN_RETRY_TARGET_CHANGED`), mais avec **`origin: 'run'` + `hiddenFromHistory: true`** — sans casser ce contrôle.
  2. **Trois origines visibles** dans le panneau `Historique` : `published` (automatique à chaque transition réussie vers `published` ou `published_partial`, **jamais** sur `publish_failed`), `manual` (à la demande via **« Marquer une version »**, libellé court optionnel, séparé de l'enregistrement `S`), `pre_restore` (automatique juste avant d'écraser l'Atelier lors d'une restauration, pour la réversibilité).
  3. **Numérotation `vN` immuable** : aucune renumérotation après suppression.
  4. **Suppressions protégées** : suppression directe **interdite** sur la version `published`/`published_partial` active ; si le snapshot est référencé par un run actif ou en quarantaine (`queued`, `running`, `worker_lost`, `quarantined`), la suppression UI applique uniquement **`hiddenFromHistory: true`**, purge physique différée après clôture du run.
- **Ce que l'US ne fait pas** : ne change pas le rendu du panneau (US-J10-E12, P10) ; ne touche pas au cycle de vie (Jalon 2) ; zero-secret : snapshots = topologie seule, pas de payload sensible.

## 2. Agent responsable

- **Owner principal** : `@15-architecte-bdd-j10`.
- **Contributeurs** : `@03-backend` (routes/use cases), `@18-canvas-supervision-ui` (panneau), `@16-runtime-engine-specialist` (purge différée après run, point de gate L), `@05-testeur-domaine`, `@08-testeur-e2e` (`WF-10`).
- **Fichiers** : modèle `WorkflowSnapshot` + contrat §7, use cases snapshots (création `published`/`manual`/`pre_restore`/`run`, restauration, suppression), routes J10 snapshots, worker de purge différée.

## 3. Analyse d'impact

- **Contrat §7** : `WorkflowSnapshot { id, workflowId, versionNumber (immuable), origin, label?, hiddenFromHistory, isActivePublished, referencedByActiveRun, createdAt }` ; `SnapshotOrigin = 'published' | 'manual' | 'pre_restore' | 'run'`.
- **Stockage** : topologie du graphe uniquement (nœuds, liens, prompts, identifiants de profils/fonctions et empreintes) — **sans duplication des binaires `MediaReference`**.
- **Rétention** : glissante (ex. 10 entrées — valeur à confirmer, point J) sur `pre_restore` et `run` ; **conservation sans limite** sur `published` et `manual` jusqu'à suppression explicite.
- **Intégrité** : `RUN_RETRY_TARGET_CHANGED` préservé ; snapshots `run` masqués mais conservés.

## 4. Dépendances

- **US-J10-E01/E02** (transitions `published`/`published_partial`/`publish_failed` qui déclenchent les snapshots `published`).
- **US-J10-E12** (rendu `Historique` dans le flux, P10) pour l'UI.
- Non-régression : G1-02 (releases), G2-01/G2-02 (supervision/replay depuis release figée).
- **Condition de passage** : tests snapshots + `WF-10` vert en CI.

## 5. Contrats et spécification fonctionnelle

- **Création** : `published` auto sur transition réussie vers `published`/`published_partial` (**jamais** `publish_failed`) ; `manual` via « Marquer une version » (libellé court optionnel) ; `pre_restore` auto avant restauration ; `run` à chaque lancement d'exécution (masqué).
- **Numérotation** : `versionNumber` attribué à la création, **immuable**, jamais renuméroté après suppression.
- **Suppression** : interdite si `isActivePublished` ; si `referencedByActiveRun` → `hiddenFromHistory: true` uniquement, purge différée après clôture du run.
- **Restauration** : crée un snapshot `pre_restore` avant d'écraser l'Atelier (réversibilité, `WF-10`).
- **Invariants** : MongoDB source de vérité ; run = snapshot figé ; 0 écriture legacy.

## 6. Erreurs et politique de dégradation

| Cas | Comportement |
|---|---|
| Suppression version active `published`/`published_partial` | **Interdite** (UI désactivée + 409 typée backend) |
| Suppression snapshot référencé par run actif/quarantaine | `hiddenFromHistory: true`, purge différée |
| Restauration | snapshot `pre_restore` créé avant écrasement |
| Snapshot `run` dans `Historique` | masqué (`hiddenFromHistory`) |

## 7. UX et texte utilisateur

- Panneau `Historique` : 3 origines visibles avec libellés `vN`, bouton **« Marquer une version »** (libellé court optionnel) ; suppressions protégées désactivées avec explication.
- Accessibilité : testids `j10-history-item-<snapshotId>`, `j10-mark-version` ; i18n ×6.

## 8. Plan d'implémentation

1. Contrat + modèle `WorkflowSnapshot` (§7) + tests.
2. Use cases de création (`published`/`manual`/`pre_restore`/`run`) branchés sur les transitions et lancements de run.
3. Routes snapshots : liste filtrée (hors `hiddenFromHistory`), `Marquer une version`, restauration (`pre_restore`), suppressions protégées.
4. Purge différée des snapshots `run` référencés après clôture du run (avec @16).
5. Tests + E2E `WF-10` (avec US-J10-E12) ; insight §10.

## 9. Tests obligatoires

- **Domaine/routes** : création des 4 origines ; `published` jamais sur `publish_failed` ; numérotation immuable après suppression ; suppression interdite si active ; `hiddenFromHistory` si run actif/quarantaine ; rétention glissante.
- **E2E `WF-10`** (v3 §8) : 1 snapshot `run`, 1 `published` (`v1`), 1 `manual` (`v2`) — ouvrir `Historique`, vérifier le layout dans le flux (US-J10-E12), restaurer `v1` (création `pre_restore`), tentative de suppression de `v1` désactivée, suppression de `v2` sans renumérotation.
- **Non-régression** : G1-02, G2-01/G2-02 (`RUN_RETRY_TARGET_CHANGED`).

## 10. Livrables attendus

- Contrat/modèle `WorkflowSnapshot` + use cases + routes + purge différée ; tests ; E2E `WF-10` (avec E12) ; i18n ×6 ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-10` vert en CI : snapshot `run` masqué, restauration crée `pre_restore`, suppression de la version active désactivée, suppression de `v2` sans renumérotation.
- [ ] 3 origines visibles + masquage `run` ; `RUN_RETRY_TARGET_CHANGED` préservé ; suppressions protégées.
- [ ] Non-régression vertes ; 0 erreur console ; CI verte au head ; insight §10.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sortie E2E `WF-10`, insight §10. (US non implémentée à ce stade — cadrage soumis à gate Jalon 3.)

## 13. Risques et rollback

- **Risque (J, arbitrage gate)** : rétention glissante « ex. 10 entrées » — valeur exacte à confirmer.
- **Risque (L, arbitrage gate)** : purge différée des snapshots `run` référencés — déclencheur (worker de clôture de run) à spécifier avec @16.
- **Rollback** : revert additif (masquage réversible, aucune suppression destructive automatique).
