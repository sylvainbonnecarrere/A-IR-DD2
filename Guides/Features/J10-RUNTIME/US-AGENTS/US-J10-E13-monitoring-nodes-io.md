# US-J10-E13 — Monitoring Live onglet 2 : détails par node + aperçu JSON I/O zero-secret (audit v3 §6.2, P8 cadré) — Jalon 4

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §6.2, §8 (`WF-11`), §9 (**P8 acceptée sous contrainte serveur**) ; **`CONTRAT-ZERO-SECRET-APERCU-IO.md`** (contrat figé @02 validé propriétaire 29/12/2026 — plafonds, denylist, taxonomie `ZEROSECRET_*`, tests bloquants, annexe A vigilance transcript).
**Jalon :** 4. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`. **Prérequis :** gate Jalon 3 validée + US-J10-E07 (structure page).

## 1. Décision et objectif

- **Objectif** (v3 §6.2) : **onglet 2 « Par node »** de BOS → Monitoring Live — tableau **filtrable** (par type de node et par statut : *OK*, *À vérifier*, *En erreur*) avec **panneau latéral de détail au clic sur une ligne**.
- **Colonnes/métriques par node** : nom + type + modèle/runtime ; **état de configuration** (Valide / Incomplet / Identifiants invalides — cause de `published_partial`) ; exécutions & inférences (total, appels LLM, retries) ; **tokens & coût** (prompt/complétion, coût estimé) ; **latence** (moyenne, p95 — inférence LLM ou sandbox Docker) ; **erreurs** (compteur, dernier message normalisé, code de sortie sandbox / statut HTTP).
- **Logs structurés & aperçu JSON I/O (`P8` cadré — non négociable zero-secret)** : journal chronologique filtrable et **aperçu JSON des entrées/sorties** avec lien vers le `runId`, **masqué et tronqué côté serveur** :
  - **plafond de taille** d'aperçu ;
  - **caviardage des clés sensibles avant envoi HTTP** ;
  - **spécifié et testé côté backend avant sérialisation HTTP, jamais côté navigateur** (arbitrage §9 P8).
- **Gate** : `WF-11` (onglet 2) — tableau par node avec erreurs, logs, **aperçu JSON I/O caviardé**, inférences, tokens, latence.
- **Ce que l'US ne fait pas** : ne change pas l'onglet 1 (US-J10-E07) ; pas de payload brut côté navigateur, jamais.

## 2. Agent responsable

- **Owner principal** : `@18-canvas-supervision-ui`.
- **Contributeurs** : `@03-backend` (**caviardage/troncature serveur avant sérialisation**), `@02-securite`/`@10-securite-audit` (contrat zero-secret), `@16-runtime-engine-specialist` (métriques latence/tokens), `@08-testeur-e2e` (`WF-11`).
- **Fichiers** : route/API d'agrégation par node (backend, caviardage inclus), page Monitoring Live onglet 2, tests backend zero-secret, E2E.

## 3. Analyse d'impact

- **Backend (non négociable P8)** : endpoint d'agrégation par node produit l'aperçu JSON I/O **déjà caviardé et tronqué** avant sérialisation HTTP ; tests backend prouvent l'absence de clés sensibles dans la réponse.
- **Frontend** : affiche uniquement l'aperçu expurgé reçu ; **aucune logique de caviardage côté navigateur**.
- **Sources** : events/transcript de runs existants (`ArtifactRef`, trace G2-01) — pas de 2e source de vérité.
- **Zero-secret** : liste des clés sensibles à caviarder et plafonds de taille à figer en contrat (point de gate N).

## 4. Dépendances

- **US-J10-E07** (structure page Monitoring Live) ; traces runs G2-01 (`/api/j10/runs/:runId/trace`).
- Non-régression : anti-leak (US-SEC-09/10), G2-01.
- **Condition de passage** : tests backend zero-secret + `WF-11` (onglet 2) verts en CI.

## 5. Contrats et spécification fonctionnelle

- **Endpoint d'agrégation par node** : filtres type/statut ; métriques §1 ; logs structurés + **aperçu JSON I/O caviardé/tronqué serveur** + lien `runId`.
- **Contrat zero-secret (P8)** : plafond de taille d'aperçu + **liste des clés sensibles caviardées**, appliqués **côté backend avant sérialisation HTTP** ; tests backend sur la réponse HTTP (aucune clé sensible, taille ≤ plafond).
- **Panneau latéral de détail** au clic sur une ligne du tableau.
- **Invariants** : zero-secret absolu ; logs expurgés ; MongoDB source de vérité.

## 6. Erreurs et politique de dégradation

- Agrégation indisponible → zone explicitée, pas de 500.
- Aperçu non disponible pour un node → métadonnées seules affichées, mention explicite.
- Aucune donnée sensible dans les réponses ; erreurs typées.

## 7. UX et texte utilisateur

- Tableau filtrable (type, statut OK/À vérifier/En erreur) + panneau latéral de détail ; aperçu JSON I/O **caviardé** visible avec mention du masquage.
- Accessibilité : testids `j10-monitoring-nodes-table`, `j10-monitoring-node-detail` ; i18n ×6.

## 8. Plan d'implémentation

1. Endpoint d'agrégation par node **avec caviardage/troncature serveur** + contrat zero-secret (§5).
2. Tests backend zero-secret sur la réponse HTTP (clés sensibles absentes, plafond respecté).
3. Onglet 2 : tableau filtrable + panneau latéral de détail + logs structurés.
4. E2E `WF-11` (onglet 2) ; insight §10.

## 9. Tests obligatoires

- **Backend zero-secret (obligatoire)** : réponse HTTP sans clés sensibles ; troncature ≤ plafond ; caviardage appliqué **avant sérialisation**.
- **Composant** : tableau filtrable, métriques §1, panneau de détail, aperçu caviardé affiché.
- **E2E `WF-11`** (onglet 2) : workflow avec ≥2 nodes et 1 erreur simulée — erreurs, logs, **aperçu JSON I/O caviardé**, inférences, tokens, latence par node.
- **Non-régression** : anti-leak, G2-01.

## 10. Livrables attendus

- Endpoint d'agrégation zero-secret + tests backend ; onglet 2 complet ; i18n ×6 ; E2E `WF-11` (onglet 2) ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-11` (onglet 2) vert en CI ; tests backend zero-secret verts (caviardage avant sérialisation prouvé).
- [ ] Tableau filtrable + métriques §1 + aperçu JSON I/O caviardé ; **aucune logique de caviardage côté navigateur**.
- [ ] Non-régression vertes ; 0 erreur console ; CI verte au head ; insight §10.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sorties tests backend zero-secret + E2E `WF-11`, insight §10. (US non implémentée à ce stade — cadrage soumis à gate Jalon 4.)

## 13. Risques et rollback

- **Risque (N, arbitrage gate)** : plafonds de taille et liste des clés sensibles à caviarder — contrat à figer avec @02 avant implémentation.
- **Risque** : fuite de secret dans l'aperçu → tests backend bloquants + relecture @02/@10.
- **Rollback** : revert (endpoint additif, désactivation de l'onglet 2 suffit).
