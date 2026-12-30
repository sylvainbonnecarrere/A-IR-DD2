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

- [x] **WF-11** (2 onglets) et **WF-12** (lien complet depuis le toast rouge) verts en CI — spec `EZIM.Jalon4.monitoring-live.e2e.spec.ts`, **Phase 3 verte au head `289af66f`** (run `52649615673`).
- [x] **Tests backend zero-secret** verts : **13 tests `zeroSecretSerializer`** (jest back 73/73) — caviardage/troncature **avant sérialisation HTTP**, fail closed `500 ZEROSECRET_PREVIEW_UNAVAILABLE`, jamais côté navigateur (P8, contrat figé + amendement plafonds).
- [x] Non-régression : `j10-e2e-gate1-parcours`, `j10-e2e-gate2-preuve`, Phase 3 complète, anti-leak (run Security `52649661435` success) — **tous verts au head `289af66f`**.
- [x] 0 erreur console ; CI verte au head ; **insights 48 (E07) / 49 (E13) §10** ; zero-secret intact (GitGuardian, Anti-Secret, No Secret In localStorage verts).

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

## 5. Livraison implémentation — preuve et verdict proposé à @09 (2026-12-30)

- **Verdict @09 FINAL 2026-12-30 : ✅ GATE JALON 4 VALIDÉE** — PR #176 mergée `fe05fc2` (head `c3a6406a`, CI 35 pass/1 skipping/0 fail, WF-11/WF-12 vérifiés log Phase 3 ; P8 conforme contrat amendé #177 `0cc6137`). Suite : Jalon 5 = phase E5 (US-J10-E08, replay WF-01…WF-13, verdict @09 → J11-MEDIAS).

- **PR #176** (ready-for-review) `vibe/jalon4-e07-e13-monitoring`, head **`289af66f`** — CI verte (run `52649615673` : Phase 3, Gate 1, Gate 2 verts ; run Security `52649661435` success ; GitGuardian pass après réécriture d'historique pour purger un JWT factice de test).
- **US-J10-E07** : page BOS → Monitoring Live 2 onglets, onglet 1 complet (indicateurs 1 h/24 h/7 j sur runs existants = M, santé runtime explicative, auteur lisible P8b, **Arrêt d'urgence confiné P7/O** — retrait des cartes Gestion, `Désactiver` conservé), **WF-12** lien toast rouge, renommage menu latéral. Insight-48.
- **US-J10-E13** : onglet 2 complet (tableau par node + logs structurés + aperçu JSON I/O) — **P8 implémenté selon le contrat figé** `CONTRAT-ZERO-SECRET-APERCU-IO.md` : sanitizer backend partagé (denylist substring + scan secrets en valeur), ordre caviarder → tronquer → sérialiser, fail closed, taxonomie `ZEROSECRET_*`, endpoint io-preview avec ownership + **13 tests backend bloquants §3 verts**. Insight-49.
- **Amendement plafonds §1 du contrat** (arbitrage propriétaire `a1f4f314`) : **16 Ko absolu / 4 Ko par I/O / 512 car. / prof 5 / 50 clés / 20 él.** — **revue @02 requise** (gouvernance §5 du contrat), note sur la PR #176.
- **Annexe A** : `GET /runs/:runId` **non modifié** — transcript brut jamais réutilisé par E13 ; correctif lecture en **PR séparée après E13** (séquencement proposé, à trancher avec @03), documenté insight-49.
- Doc §2b : TODO référencé dans `jalon4-docs-impact-preparation.md` (docs/ non créé, P3 en pause) ; **7 chemins protégés non impactés**.

**Verdict proposé à @09 : ✅ VALIDATION DE LA GATE JALON 4** — critères §2 cochés, WF-11/WF-12 prouvés en CI au head `289af66f`. En attente de la validation effective de @09 (+ revue @02 de l'amendement plafonds) avant merge de la PR #176 (sur autorisation utilisateur) puis **Jalon 5/E08** (replay global WF-01…WF-13).
