# GATE — Jalon 1 « Socle transverse (charte, header & toasts) » — dossier de validation

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` (§2.1, §2.2, §4.1, §8, §9).
**Base code :** main `82289088` · **Branche des US :** `vibe/ux-review-2026-12-21` · **Date :** 2026-12-29.
**Règle EZIM :** aucune implémentation ni passage au Jalon 2 sans **validation de cette gate par @09**.

## 1. US du Jalon 1 et gates Playwright

| US | Contenu | Gate WF | Owner |
|---|---|---|---|
| **US-J10-E09** `US-J10-E09-header-epure-carte.md` | Header épuré de la Carte (§4.1) : triplet `Atelier` \| menu de publication \| `Historique`, badges techniques retirés | **WF-01** | @18 |
| **US-J10-E03** `US-J10-E03-workflow-actuel-tim-scheduling.md` | Bandeau `Workflow Actuel : <Nom>` lecture seule partout + TIM Scheduling (sélecteur retiré, libellés CRON P1/P1b avant soumission) | **WF-13** | @18 + @17 |
| **US-J10-E04** `US-J10-E04-toaster-unifie.md` | Toaster unifié : ancrage sous header, tones green/orange/red, dédup `workflow-save`, rouge persistant | **WF-12** (placement ; lien reporté au Jalon 4 — point A §3) | @07 |
| **US-J10-E10** `US-J10-E10-menu-lateral-entries.md` | Menu latéral : retrait des entrées sans page dédiée (P4, **pas de badge « à venir »**) | Pas de WF dédiée — verdict @09 | @06 |

## 2. Critères de gate (après implémentation des 4 US)

- [ ] **WF-01**, **WF-12** (placement), **WF-13** verts en CI (`tests/e2e/workflow-lifecycle-and-monitoring.spec.ts`).
- [ ] Non-régression : `j10-e2e-gate1-parcours`, `j10-e2e-gate2-preuve`, G1-03 (scheduler), semi-E2E anti-leak (US-SEC-09/10).
- [ ] 0 erreur console navigateur ; CI verte au head de chaque PR ; ≥1 insight §10 par US livrée.
- [ ] Zero-secret : 0 secret dans les toasts/header/menu (tests + grep).

## 3. Points d'arbitrage à trancher par @09 **avant** validation

| # | Point | Recommandation |
|---|---|---|
| **A** | **WF-12** exige un lien vers **BOS → Monitoring Live**, page livrée au **Jalon 4**. Au Jalon 1 : placement + toast rouge persistant validés ; assertion du **lien** reportée au Jalon 4 (WF-12 rejouée intégralement). | Accepter le report d'assertion, **ou** exiger un stub Monitoring Live minimal au Jalon 1. |
| **B** | **US-J10-E09** : le triplet strict §4.1 retire les icônes **export JSON** et **config** du header. | Relocalisation proposée : menu de la carte ; à confirmer. |
| **C** | **US-J10-E10 (P4)** : sort de **« Monitoring en direct »** (page générique actuelle, deviendra Monitoring Live au Jalon 4). | **Conserver** jusqu'au Jalon 4 puis le renommer Monitoring Live. |
| **D** | **US-J10-E09** : entre Jalon 1 et Jalon 4, le **kill switch** quitte le header mais reste sur les cartes de *Gérer ses workflows* ; confinement final dans Monitoring Live au Jalon 4 (v3 §6.1, P7). | Valider l'état transitoire. |
| **E** | **US-J10-E03** : état vide si aucun workflow courant sur TIM Scheduling (message invitant à *Gérer ses workflows*). | Valider la formulation. |

## 4. Verdict de gate

- **Verdict @09 :** ⬜ Validée ⬜ Validée avec modifications ⬜ Refusée
- **Date / commentaire :** …
- **Prochaine étape autorisée après validation :** implémentation des US du Jalon 1 (branches + PR draft + CI verte), puis **Jalon 2** (cycle de vie 6 états, sauvegarde, bouton `S` — US-J10-E01/E02/E05 + P6/P6b) sur validation des gates WF-02 à WF-09.
