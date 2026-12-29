# US-J10-E01 — Contrat `WorkflowLifecycleState` (6 états) + machine de transitions serveur (audit v3 §3, §7) — Jalon 2

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §3, §7, §8 (`WF-06`, `WF-08`).
**Jalon :** 2 — Cycle de vie, sauvegarde et bouton `S`. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`.
**Prérequis de gate :** gate Jalon 1 validée (2026-12-29).

## 1. Décision et objectif

- **Problème réel prouvé** (v3 §3) : le cycle de vie du workflow n'a pas de machine d'états unifiée exposée ; « Brouillon » est écarté — **Atelier est un mode d'utilisation interactif à part entière**.
- **Objectif mesurable** : implémenter le contrat `WorkflowLifecycleState = 'workshop' | 'publishing' | 'published' | 'published_partial' | 'publish_failed' | 'disabled'` (v3 §7) avec **table des transitions autorisées/interdites** (§3) et **persistance serveur de `publishing` qui survit à `page.reload()`** (`WF-06`) ; en cas d'**échec total de publication**, l'**ancienne version publiée reste active** (`WF-08`).
- **Ce que l'US ne fait pas** : ne touche pas à l'UI (US-J10-E02/E05/E11) ; ne crée pas d'exécution one-shot (P1b option B rejetée) ; zero-secret inchangé ; MongoDB = seule source de vérité.

## 2. Agent responsable

- **Owner principal** : `@15-architecte-bdd-j10`.
- **Contributeurs** : `@03-backend` (routes/use cases), `@09-architecte-applicatif` (ADR si écart), `@05-testeur-domaine` (tests contrat), `@08-testeur-e2e` (`WF-06`, `WF-08`).
- **Fichiers sous responsabilité** : contrat de domaine workflow (nouveau `WorkflowLifecycleState` + transitions), modèle Mongo workflow/deployment (champ d'état additif), use cases de publication/désactivation, routes J10 associées.

## 3. Analyse d'impact

- **Domaine** : nouvelle machine d'états ; transitions §3 :
  - `workshop → publishing` (Publier) ; `publishing → published` / `published_partial` / `publish_failed` (résolution serveur) ;
  - `published → disabled` / `published_partial → disabled` (Désactiver) ; `publish_failed → publishing` (Réessayer) ; `disabled → workshop` (Activer l'atelier) ; `disabled → publishing` (Publier direct).
- **Persistance** : champ d'état additif sur le workflow/deployment ; `publishing` persisté **côté serveur** (survit au refresh) ; **aucune migration destructive** — point d'arbitrage de gate §13 (F).
- **Règle déclencheurs auto (§3)** : `workshop` → inactifs (sauf `Error Trigger`) ; `published` → tous actifs ; `published_partial` → valides actifs, en erreur isolés ; `publish_failed` → aucun nouveau déclencheur, ancienne version active ; `disabled` → tous inactifs.
- **Invariants EZIM** : sélection ≠ activation ; run autonome = release figée ; 0 écriture legacy `Workflow.nodes/edges`.

## 4. Dépendances

- Gate Jalon 1 validée ; US-J10-E09/E03 livrées (header) pour l'UI.
- Non-régression : cycle release/activation existant (G1-02), kill switch (G2-04), scheduler (G1-03).
- **Condition de passage à l'US suivante** : tests contrat + `WF-06`/`WF-08` verts en CI.

## 5. Contrats et spécification fonctionnelle

- **Contrat §7** : `WorkflowLifecycleState` (6 valeurs) + transitions autorisées/interdites exhaustivement testées.
- **`publishing` persisté serveur** : après clic Publier (avec sauvegarde flush), l'état `publishing` est stocké ; après `page.reload()`, l'UI affiche `Publication…` jusqu'à résolution (`WF-06`).
- **Échec total de publication** : transition `publish_failed`, **ancienne version publiée conservée active** (`WF-08`) ; snapshot `published` **jamais créé** sur `publish_failed` (v3 §5).
- **Erreurs typées** : transitions invalides → 409 typées ; ownership 403 ; validation publication 422.
- **Audit** : chaque transition journalisée (acteur/raison). Zero-secret : pas de payload dans les events d'audit.

## 6. Erreurs et politique de dégradation

| Cas | Code | Comportement |
|---|---|---|
| Transition interdite | 409 typée | état inchangé, toast d'état courant |
| Ownership refusée | 403 | message, audit 403 |
| Publication en échec | `publish_failed` | ancienne version active conservée (`WF-08`) |
| Serveur indisponible pendant `publishing` | — | état `publishing` persisté, résolution au retour serveur (`WF-06`) |

## 7. UX et texte utilisateur

- Libellés UI §3 : `Atelier`, `Publication…`, `En ligne`, `Publié (à vérifier)`, `Échec`, `Désactivé` (affichage pris en charge par US-J10-E02).
- Backend : erreurs métier typées, jamais de 500 brut ; i18n ×6 côté messages.

## 8. Plan d'implémentation

1. Contrat `WorkflowLifecycleState` + table des transitions + tests exhaustifs (`@15`/`@05`).
2. Persistance additive de l'état serveur (`publishing` inclus) + use cases de transition.
3. Routes J10 de publication/désactivation/réessai avec audit.
4. Tests routes (mongo mémoire) + E2E `WF-06`, `WF-08` ; insight §10.

## 9. Tests obligatoires

- **Contrat** : chaque transition autorisée/interdite testée (§3).
- **Routes** : `publishing` persisté + résolution ; `publish_failed` conserve l'ancienne version active ; transitions invalides → 409 ; 403/422.
- **E2E `WF-06`** : publication mockée lente (2 s) + changement non sauvé → `flushBeforePublish` (US-J10-E05) puis `page.reload()` → UI `Publication…` jusqu'à `En ligne`.
- **E2E `WF-08`** : `v1` publiée, nouvelle publication en échec total → diode `Échec`, `v1` reste active dans `Historique`.
- **Non-régression** : G1-02, G2-04, G1-03.

## 10. Livrables attendus

- Contrat + transitions + tests ; persistance additive ; routes/use cases avec audit ; E2E `WF-06`/`WF-08` ; i18n messages ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] 6 états + transitions §3 implémentés et testés ; `publishing` survit au reload (`WF-06` vert).
- [ ] `publish_failed` conserve l'ancienne version active (`WF-08` vert) ; aucun snapshot `published` sur échec.
- [ ] Non-régression G1-02/G2-04/G1-03 vertes ; CI verte au head ; 0 erreur console ; insight §10.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sorties E2E `WF-06`/`WF-08`, insight §10. (US non implémentée à ce stade — cadrage soumis à gate Jalon 2.)

## 13. Risques et rollback

- **Risque (F, arbitrage gate)** : migration de l'état serveur → champ **additif** avec défaut explicite, jamais de migration destructive ; rollback = revert additif.
- **Risque** : `publishing` bloqué si résolution jamais reçue → résolution serveur garantie + réconciliation au reload (`WF-06`).
- **Rollback** : revert des routes/contrats additif.
