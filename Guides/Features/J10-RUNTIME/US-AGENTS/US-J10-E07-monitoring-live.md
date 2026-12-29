# US-J10-E07 — BOS → Monitoring Live : structure 2 onglets + onglet 1 (audit v3 §6.1, P7/P8b) — Jalon 4

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §6.1, §8 (`WF-11`, `WF-12`), §9 (`P7` acceptée avec garde-fou, `P8b` acceptée).
**Jalon :** 4 — Monitoring Live. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`. **Prérequis :** gate Jalon 3 validée.

## 1. Décision et objectif

- **Objectif** (v3 §6) : la page **BOS → Monitoring Live** reçoit tous les badges techniques retirés du header de la carte (§4.1) et s'organise en **deux onglets**, directement accessibles depuis les liens des toasts rouges/orange (US-J10-E04). La présente US couvre la **structure + l'onglet 1** ; l'onglet 2 (détails par node + aperçu JSON I/O zero-secret) est **US-J10-E13**.
- **Onglet 1 — Indicateurs généraux et historique d'erreurs/logs** (`WF-11`) :
  - **Bandeau d'état & exploitation** : état courant du cycle de vie (`Atelier`, `Publication…`, `En ligne`, `Publié (à vérifier)`, `Échec`, `Désactivé`), **version publiée active `vN`**, date de dernière publication.
  - **Distinction visible sans survol entre arrêt normal et arrêt d'urgence (`P7`, garde-fou)** :
    - **`Désactiver`** (arrêt normal, déclencheurs coupés, runs en cours autorisés à finir) : bouton secondaire neutre avec icône pause — présent dans le menu de publication de la carte et sur les cartes de *Gérer ses workflows*.
    - **`Arrêt d'urgence`** (blocage immédiat de tout nouveau run) : **réservé à BOS → Monitoring Live** — bouton destructif rouge séparé visuellement, icône octogone stop, **sous-titre permanent « Bloque immédiatement tout nouveau run »**. **Non dupliqué sur les cartes de *Gérer ses workflows*** : cette US **confirme le confinement final** acté transitoirement en gate Jalon 1 (point D) — le kill switch quitte les cartes à ce jalon.
  - **Santé runtime & prérequis (ex-badges du header)** : compatibilité infrastructure (version MongoDB détectée vs requise, action **`Préparer le runtime` déplacée ici**), état de complétude du graphe (nœuds sans identifiants/champs requis), état des déclencheurs (Cron, webhooks de production, événements applicatifs, détection d'`Error Trigger`).
  - **Historique des erreurs et logs du workflow** : journal chronologique filtrable (incidents runtime, échecs de publication, événements de cycle de vie) avec **attribution d'auteur lisible (`P8b`)** : `displayName` ou identifiant court stable **plutôt que les 8 derniers caractères bruts de l'id** (`J10AuditPanel.tsx:128-150`).
  - **Indicateurs agrégés** (fenêtre 1 h / 24 h / 7 j) : nombre d'exécutions (réussies, en cours, échouées, en quarantaine/`worker_lost`), taux de succès, latence médiane/p95, appels d'inférence LLM, tokens entrée/sortie, coût estimé.
- **Gates** : `WF-11` (onglet 1), `WF-12` (**lien complet** — la page Monitoring Live existe désormais, l'assertion reportée en gate Jalon 1 (point A) est rejouée intégralement).
- **Ce que l'US ne fait pas** : pas d'onglet 2 (US-J10-E13) ; zero-secret strict ; MongoDB source de vérité (lecture seule, pas de 2e source).

## 2. Agent responsable

- **Owner principal** : `@18-canvas-supervision-ui`.
- **Contributeurs** : `@16-runtime-engine-specialist` (santé runtime, indicateurs agrégés), `@07-designer-ux` (charte), `@06-frontend`, `@02-securite`/`@10-securite-audit` (zero-secret, kill switch), `@08-testeur-e2e` (`WF-11`, `WF-12`).
- **Fichiers** : nouvelle page BOS Monitoring Live (+ route `/bos/monitoring-live`), `components/workflow/J10AuditPanel.tsx` (auteur lisible), contrôles kill switch (`WorkflowPilotageControls`, cartes Gestion), i18n, tests, E2E.

## 3. Analyse d'impact

- **Navigation** : la page Monitoring Live existe ; le lien des toasts rouges/orange (US-J10-E04) devient pleinement fonctionnel ; **« Monitoring en direct » du menu latéral est renommé Monitoring Live** (arbitrage gate Jalon 1, point C).
- **Kill switch** : confinement final dans Monitoring Live (P7) ; `Désactiver` (arrêt normal) reste sur menu de publication + cartes Gestion ; **aucune action urgente perdue** entre le header (retiré au Jalon 1) et cette page — point de gate O.
- **Auteur lisible (`P8b`)** : remontée du `displayName`/identifiant court stable depuis le backend (events d'audit) ; suppression du suffixe brut d'id.
- **Zero-secret** : logs expurgés ; aucun payload complet dans les logs ou toasts.

## 4. Dépendances

- **US-J10-E04** (toasts avec liens) ; **US-J10-E01/E02** (état du cycle de vie, `vN`) ; **US-J10-E13** (onglet 2, même page).
- Non-régression : G2-04 (pilotage), G1-02 (activation/désactivation), kill switch (audit).
- **Condition de passage** : `WF-11` (onglet 1) + `WF-12` (lien complet) verts en CI.

## 5. Contrats et spécification fonctionnelle

- **Route** : `/bos/monitoring-live?tab=overview` (onglet 1) et `?tab=nodes` (onglet 2, US-J10-E13) — conforme `AppToast.link.to` (v3 §7).
- **Onglet 1** : bandeau d'état + `vN` + date de publication ; santé runtime/prérequis ; historique erreurs/logs **auteur lisible** ; indicateurs agrégés 1 h/24 h/7 j ; **Arrêt d'urgence** (rouge, octogone, sous-titre permanent) **uniquement ici**.
- **`Désactiver`** : bouton secondaire neutre icône pause, sur menu de publication + cartes Gestion.
- **Bandeau `Workflow Actuel : <Nom>`** en header de Monitoring Live (v3 §6).
- **Invariants** : sélection ≠ activation ; kill switch ≠ désactivation normale (audit distinct, raison obligatoire au lever) ; zero-secret.

## 6. Erreurs et politique de dégradation

- Santé runtime indeterminée → état « inconnu — recharger », pas de badge inventé.
- Indicateurs agrégés indisponibles → zone vide explicitée, pas de 500.
- Kill switch : reason obligatoire au lever (comportement existant préservé), audit des transitions.

## 7. UX et texte utilisateur

- Onglets `Vue d'ensemble` / `Par node` ; sous-titre permanent « Bloque immédiatement tout nouveau run » sur l'Arrêt d'urgence ; auteur lisible dans les logs.
- Accessibilité : testids `j10-monitoring-live`, `j10-kill-switch-toggle`, `j10-monitoring-audit-author` ; i18n ×6.

## 8. Plan d'implémentation

1. Page Monitoring Live + route + header `Workflow Actuel` + onglets (structure).
2. Onglet 1 : bandeau d'état/`vN`/date, santé runtime/prérequis (déplacement ex-badges header + `Préparer le runtime`).
3. Historique erreurs/logs avec **auteur lisible** (`P8b`).
4. **Arrêt d'urgence confiné** dans Monitoring Live + retrait des cartes Gestion (confinement final P7) ; `Désactiver` conservé.
5. Indicateurs agrégés (fenêtres 1 h/24 h/7 j).
6. Tests + E2E `WF-11` (onglet 1), `WF-12` (lien complet) ; insight §10.

## 9. Tests obligatoires

- **Composant** : onglet 1 complet (§5) ; Arrêt d'urgence présent **uniquement** dans Monitoring Live ; auteur lisible (pas de suffixe brut d'id).
- **E2E `WF-11`** (onglet 1) : indicateurs globaux, santé runtime, historique erreurs/logs (auteur lisible), arrêt d'urgence distinct.
- **E2E `WF-12`** (intégral) : toast rouge → **lien ouvre BOS → Monitoring Live sur le workflow courant**.
- **Non-régression** : G2-04, G1-02, audit kill switch, anti-leak.

## 10. Livrables attendus

- Page Monitoring Live (structure + onglet 1) ; auteur lisible `P8b` ; Arrêt d'urgence confiné + retrait cartes Gestion ; menu latéral renommé ; i18n ×6 ; tests ; E2E `WF-11`/`WF-12` ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-11` (onglet 1) et `WF-12` (lien complet) verts en CI.
- [ ] Arrêt d'urgence **uniquement** dans Monitoring Live, distinct de `Désactiver` sans survol ; auteur lisible `P8b`.
- [ ] Non-régression vertes ; 0 erreur console ; CI verte au head ; insight §10.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sorties E2E `WF-11`/`WF-12`, insight §10. (US non implémentée à ce stade — cadrage soumis à gate Jalon 4.)

## 13. Risques et rollback

- **Risque (O, arbitrage gate)** : retrait du kill switch des cartes Gestion → vérifier qu'**aucune action urgente n'est perdue** entre Jalon 1 et ce jalon.
- **Risque (M, arbitrage gate)** : sources des indicateurs agrégés (events runs existants ?) à confirmer avec @16.
- **Rollback** : revert (page additive, routes additives).
