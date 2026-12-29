# J10 — Plan de livraison « États, header, toasts, snapshots, Monitoring Live » (avant J11)

**Référence unique :** `../J10-audit-etats-header-snapshots-monitoring-airdd2.md`, **§1–§8 uniquement**.
L'**annexe §9** (propositions UX/QA de la revue page par page 2026-12-21) est **hors backlog actuel** :
elle sera étudiée avec les insights de chaque jalon, puis arbitrée en fin de backlog (décision utilisateur, 2026-12-29).
**Date :** 2026-12-29 · **Arbitre :** @09-architecte-applicatif · **Backlog détaillé :** `j10-backlog-etats-monitoring.md`.

> **Mise à jour 2026-12-29 :** le **référentiel unique est désormais la v3** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` (inclut les arbitrages §9 sur l'annexe UX/QA). Le découpage des jalons est revu par l'utilisateur : **Jalon 1** socle transverse (charte/header/toasts — US-J10-E09/E03/E04/E10, gates WF-01/WF-12/WF-13), **Jalon 2** cycle de vie 6 états + sauvegarde + bouton `S` (WF-02…WF-09), **Jalon 3** snapshots dans le flux (WF-10), **Jalon 4** Monitoring Live (WF-11). Les US sont détaillées en format 13 sections au fil des jalons, chaque jalon soumis à **validation de gate @09** (`US-AGENTS/GATE-JALON-1-VALIDATION.md` pour le Jalon 1) avant passage au suivant. Les jalons E0→E5 ci-dessous restent le cadrage initial.

## 1. Objectif de livraison

Livrer **avant l'ouverture de J11-MEDIAS** :

1. le **cycle de vie à 6 états** du workflow (`workshop`, `publishing`, `published`, `published_partial`, `publish_failed`, `disabled`) avec libellés, diodes et surfaces d'édition (audit §3) ;
2. le **header épuré** de la Carte des Workflows + bandeau `Workflow Actuel : <Nom>` en lecture seule partout (§2.1, §4.1) ;
3. le **toaster unifié** (position sous header, code couleur vert/orange/rouge, déduplication) (§2.2) ;
4. la **sauvegarde** : bouton flottant `S`, auto-save 1–5 s, `flushBeforePublish` (§4) ;
5. l'**unification des snapshots** dans le tiroir `Historique` (§5) ;
6. la page **BOS → Monitoring Live** en 2 onglets (§6),

le tout prouvé par la **spec E2E `WF-01…WF-13`** (audit §8).

## 2. Non-négociables (rappel EZIM, contraignent chaque US)

- MongoDB = seule source de vérité persistante ; `useDesignStore` source unique du graphe en édition ; **0 écriture** des legacy `Workflow.nodes/edges`.
- **Sélection** (`Workflow.isActive`) ≠ **activation** (`WorkflowDeployment.status`) ; désactivation normale ≠ kill switch (jamais de kill switch implicite).
- Run autonome = **release/snapshot figé**, jamais le brouillon ; Atelier = brouillon + tests ; Supervision = release exacte du run.
- **Zero-secret** : logs expurgés de tout secret, pas de payload complet dans les logs ; `browser-loopback` interdit en autonome.
- Process EZIM : branche + **PR draft au 1er push**, CI verte au head, **≥1 insight §10 par US livrée**, DoD 0 erreur console navigateur.

## 3. Jalons (ordre strict E0 → E5)

| Jalon | Contenu (US) | Entrée | Sortie / preuve | Owners |
|---|---|---|---|---|
| **E0 — Cadrage & contrats** | Contrats TS de référence (audit §7) : `WorkflowLifecycleState`, `SaveMode`, `AutoSaveIndicator`, `SnapshotOrigin`, `ToastTone`, `AppToast`, `WorkflowSnapshot` ; terminologie ; ADR si écart | Audit §1–§8 validé | Contrats écrits + backlog validé par @09 | @09 + @15 |
| **E1 — Cycle de vie 6 états + header** | US-J10-E01 (contrat/machine de transitions serveur), US-J10-E02 (header épuré, diodes, menu de publication), US-J10-E03 (`Workflow Actuel` lecture seule + suppression du sélecteur TIM Scheduling) | E0 | WF-01, WF-05, WF-07, WF-08, WF-09, WF-13 verts ; transitions §3 prouvées | @15 + @18 + @07 + @17 |
| **E2 — Sauvegarde & toasts** | US-J10-E05 (bouton `S`, auto-save 1–5 s, `flushBeforePublish`), US-J10-E04 (toaster unifié, dédup `workflow-save`, liens Monitoring Live) | E1 | WF-02, WF-03, WF-04, WF-06, WF-12 (position) verts | @06 + @18 + @07 |
| **E3 — Snapshots / Historique** | US-J10-E06 (origines `published`/`manual`/`pre_restore`/`run`, `hiddenFromHistory`, versions immuables, suppressions protégées, rétention) | E2 | WF-10 vert ; tiroir Historique conforme §5 | @15 + @03 + @18 |
| **E4 — Monitoring Live (BOS)** | US-J10-E07 (2 onglets : indicateurs globaux + détails par node ; santé runtime/prérequis ex-badges header ; **Arrêt d'urgence déplacé ici** ; `vN` + date de publication ; logs zero-secret) | E3 | WF-11, WF-12 verts ; badges techniques absents du header (§4.1) | @18 + @16 + @02/10 |
| **E5 — Preuve & verdict avant J11** | US-J10-E08 (spec `tests/e2e/workflow-lifecycle-and-monitoring.spec.ts` WF-01…WF-13 + job CI) ; revue @09 | E1–E4 livrés | **WF-01…WF-13 verts en CI + verdict @09** → J11-MEDIAS débloqué | @08 + @05 + @09 |

Règle des gates EZIM maintenue : **on ne détaille en US (format 13 sections) que le jalon en cours** ; les US suivantes restent au backlog consolidé.

## 4. Séquencement avant J11

- Chaque jalon = branche dédiée + PR draft + CI verte + insight §10, **mergé avant d'ouvrir le jalon suivant**.
- **J11-MEDIAS ne s'ouvre qu'après le verdict @09 du jalon E5** (WF-01…WF-13 verts en CI + preuve opérateur si requis par @09).
- **Annexe §9** : revue transverse avec les insights de chaque jalon (E1…E5), arbitrage final par @09 en fin de backlog — aucune US de l'annexe n'est planifiée ici.

## 5. Risques transverses

| Risque | Parade |
|---|---|
| Refonte du sélecteur de modes (Atelier/En direct/Historique → Atelier \| menu publication \| Historique) | Non-régression E2E Gate 1/2 à chaque jalon E1/E2 |
| Auto-save en concurrence avec `flushBeforePublish` | Annulation du debounce au clic Publier/Réessayer + toast rouge si échec de sauvegarde (§4.3) |
| Empilement des toasts en auto-save | Déduplication sur clé fixe `workflow-save` (§2.2, §4.2) |
| Monitoring Live = 2e source de vérité | Lecture depuis MongoDB/runs existants uniquement ; zero-secret strict (§6.2) |
| Snapshots : suppression d'une version active ou référencée par un run | Interdits §5 : `hiddenFromHistory` + purge différée après clôture du run |
| Arrêt d'urgence déplacé vers Monitoring Live | Distinction visible avec « Arrêter l'automatisation » (audit §4.1 + §6.1) ; non-régression G2-04 |
