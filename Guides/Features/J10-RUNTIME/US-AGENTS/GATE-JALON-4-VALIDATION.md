# GATE — Jalon 4 « BOS → Monitoring Live (2 onglets) » — dossier de validation

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` (§6, §8 `WF-11`/`WF-12`, §9 `P7`/`P8`/`P8b`).
**Base code :** main `82289088` · **Branche des US :** `vibe/ux-review-2026-12-21` · **Date :** 2026-12-29.
**Prérequis :** gate Jalon 3 **validée avec recommandations** (2026-12-29).
**Règle EZIM :** aucune implémentation ni passage au Jalon suivant sans **validation de cette gate par @09**.

## 1. US du Jalon 4 et gates Playwright

| US | Contenu | Gates WF | Owner |
|---|---|---|---|
| **US-J10-E07** `US-J10-E07-monitoring-live.md` | Page Monitoring Live (structure 2 onglets + **onglet 1** : indicateurs globaux, santé runtime/prérequis ex-badges, historique erreurs/logs **auteur lisible P8b**, **Arrêt d'urgence confiné P7**) + confinement final kill switch hors cartes Gestion + renommage menu latéral | **WF-11** (onglet 1), **WF-12** (lien complet) | @18 + @16 |
| **US-J10-E13** `US-J10-E13-monitoring-nodes-io.md` | **Onglet 2** : tableau filtrable par node (configuration, exécutions, inférences, tokens/coût, latence, erreurs) + logs structurés + **aperçu JSON I/O caviardé/tronqué côté backend avant sérialisation HTTP (P8)** | **WF-11** (onglet 2) + tests backend zero-secret | @18 + @03 + @02/10 |

## 2. Critères de gate (après implémentation des 2 US)

- [ ] **WF-11** (2 onglets) et **WF-12** (lien complet depuis le toast rouge) verts en CI.
- [ ] **Tests backend zero-secret** verts : caviardage/troncature **avant sérialisation HTTP**, jamais côté navigateur (P8).
- [ ] Non-régression : `j10-e2e-gate1-parcours`, `j10-e2e-gate2-preuve`, G2-04, G1-02, anti-leak.
- [ ] 0 erreur console ; CI verte au head ; ≥1 insight §10 par US.

## 3. Points d'arbitrage à trancher par @09 **avant** validation

| # | Point | Recommandation |
|---|---|---|
| **M** | **US-J10-E07** : sources des **indicateurs agrégés** (1 h/24 h/7 j) — events runs existants ? | Réutiliser les events/runs existants (pas de nouvelle source), à confirmer avec @16. |
| **N** | **US-J10-E13** : contrat zero-secret de l'aperçu JSON I/O — **plafonds de taille + liste des clés sensibles** à caviarder. | Figer le contrat avec @02 **avant** implémentation ; tests backend bloquants. |
| **O** | **US-J10-E07** : **confinement final** de l'Arrêt d'urgence (retrait des cartes *Gérer ses workflows*, P7) — vérifier qu'**aucune action urgente n'est perdue** depuis le retrait du header (Jalon 1). | Valider le confinement final ; `Désactiver` reste sur menu de publication + cartes. |

## 4. Verdict de gate

- **Verdict @09 : ✅ Validée avec recommandations — 2026-12-29.**
- **Arbitrages actés** (recommandations retenues) :
  - **M** : indicateurs agrégés réutilisent les **events/runs existants** (pas de nouvelle source), à confirmer avec @16 à l'implémentation (US-J10-E07).
  - **N** : **contrat zero-secret figé avec @02 avant implémentation** — plafonds de taille + liste des clés sensibles caviardées, tests backend bloquants (US-J10-E13).
  - **O** : **confinement final** de l'Arrêt d'urgence validé — retrait des cartes *Gérer ses workflows*, `Désactiver` conservé sur menu de publication + cartes (US-J10-E07).
- **Bilan :** les **4 jalons de cadrage US sont complets** (Jalons 1–4 validés avec recommandations). Prochaine étape : implémentation des US jalon par jalon (branches + PR draft + CI verte, gates WF prouvées), puis **rejeu intégral de la spec E2E WF-01…WF-13 (US-J10-E08)** pour le **verdict final @09 avant ouverture de J11-MEDIAS**.
