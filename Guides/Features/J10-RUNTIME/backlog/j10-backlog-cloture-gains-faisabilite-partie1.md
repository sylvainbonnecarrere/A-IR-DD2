---
statut: vivant
jalon: J10 (clôture)
dernière-revue: 2026-12-29
propriétaire: @09
---

# J10 — Clôture : analyse des gains et plan de faisabilité (audit régulier v3, Partie 1)

**Date :** 29 décembre 2026
**Source :** document de l'auditeur régulier « Analyse du cap et prompt documentation (v3, 29 décembre 2026) », **Partie 1** (§4.2 à §4.10 et §5).
**Décideur :** Agent 09 — Architecte applicatif central
**Branche :** `vibe/j10-docs-readme-7d377b2a`
**Statut :** proposition à arbitrer par le propriétaire — aucun développement engagé.

Ce document est le livrable de l'**étape 2** : pour chaque recommandation de la Partie 1, l'analyse des gains attendus et la faisabilité (effort relatif, dépendances, risques, agents), dans l'ordre de séquencement proposé. L'**étape 1** (vitrine documentation/README, phases P0–P6) est traitée dans `backlog/J1-docs/` et reste en attente de validations.

Les faits ci-dessous ont été **revérifiés dans le code le 29/12/2026** : `reactflow ^11.11.4` ; JWT dans `localStorage` (`auth_data_v1` : `contexts/AuthContext.tsx`, `services/arcLLMService.ts`, `utils/authSessionStorage.ts`) ; CSP en `Report-Only` uniquement (`vite.config.ts`, `backend/src/server.ts`) ; `apiKey` encore présent dans `backend/src/routes/llm-configs.routes.ts` ; routes `local-llm`/`lmstudio` en `optionalAuth` ; 11 fonctions natives dans `backend/python/native/` (`agent`, `bash`, `edit`, `ls`, `multi_edit`, `read`, `todo_read`, `todo_write`, `web_fetch`, `web_search`, `write`) ; `LOCAL_MODEL_NOT_ALLOWED` dans `j10WorkflowDeployments.routes.ts` ; clé i18n `workflow_card_active` présente ; aucune route `/api/j10/overview`.

Effort relatif : **S** (< 1 lot) / **M** (1 à 2 lots) / **L** (refonte multi-couches). Pas d'estimation en jours : dépend du rythme de validation du propriétaire.

---

## §4.2 — Critique : ligne d'état dérivée « Publié · triggers armés »

**Gains.**
- Supprime la confusion « mon workflow est autonome alors qu'il ne l'est pas » : avec deux axes indépendants (publication + armement des triggers), un workflow publié sans trigger armé ne se lance jamais, sans aucun indicateur à l'écran.
- Aligne l'UI sur le comportement réel du scheduler (`deployment_not_active`, `trigger_disarmed`, `trigger_not_in_release`).
- **Zéro nouvelle persistance** : calcul d'affichage uniquement, sur les données deployment + triggers existantes.

**Faisabilité : M (frontend).** Toaster à l'arrivée sur la carte + bandeau d'état sur la carte et la page Gestion (« Publié · 2 triggers armés · prochain run 14:00 » / « aucun trigger de TIM armé : rien ne se lancera »), compteurs de triggers et dernière date de déclenchement sur les blocs de Gestion. Données déjà exposées par `j10WorkflowDeployments` / `j10WorkflowTriggers`.
**Risque :** faible. **Agents :** @18-canvas-supervision-ui (owner), @06-frontend, @07-designer-ux, @08-testeur-e2e.
**Séquencement :** à ajouter au **Jalon 3** (selon §5 de l'audit).

## §4.3 — Haute : sécurité à solder avant COM persistant et MCP

Quatre sous-chantiers, vérifiés dans le code :

| # | Point | État constaté | Effort |
|---|---|---|---|
| 3a | `apiKey` encore accepté par `POST /api/llm-configs` | présent dans `llm-configs.routes.ts` | S–M |
| 3b | Routes locales en `optionalAuth` (IP privées littérales) | `local-llm.routes.ts`, `lmstudio.routes.ts` | M |
| 3c | JWT en `localStorage` (`auth_data_v1`) | `AuthContext.tsx`, `authSessionStorage.ts`, `arcLLMService.ts` | L |
| 3d | CSP en `Report-Only` (Monaco impose `wasm-unsafe-eval`) | `vite.config.ts`, `server.ts` | M–L |
| 3e | Pare-feu egress staging | toujours au TODO | M (ops) |

**Gains.** Une faille XSS ne donne plus le compte entier (3c) ; la CSP bloquante réduit la surface d'attaque (3d) ; la persistance des jetons OAuth COM (Notion, messagerie) devient acceptable (3a/3b) ; le mode `dedicated` devient défendable sur serveur exposé.
**Faisabilité :** le point dur est **3c** (migration session JWT `localStorage` → cookie HttpOnly : impacte tout le front auth, les guests `sessionStorage`, et les tests E2E). 3a/3b sont des lots courts et indépendants. 3d dépend de 3c en partie (audit Monaco). 3e est opérationnel.
**Condition non négociable (audit §4.3) : aucune US « persistance backend COM » ni MCP tant que ces points ne sont pas soldés.**
**Agents :** @02-securite (owner), @03-backend, @06-frontend, @10-securite-audit (revue), @04-cicd-installation (3e).
**Proposition de lots :** L1 = 3a + 3b (avec variable `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` obligatoire en mode `dedicated`) ; L2 = 3c ; L3 = 3d ; L4 = 3e.

## §4.4 — Haute : fonctions natives du sandbox non testées

**Gains.** Les 11 fonctions (`bash`, `write`, `edit`, `multi_edit`, `ls`, `read`, `todo_read`, `todo_write`, `agent`, `web_fetch`, `web_search`) sont les capacités les plus puissantes (écriture, exécution) et les moins vérifiées ; le runtime J10 n'en exploite qu'une (`web_fetch`), donc les autres ne sont testées par personne.
**Faisabilité : M.** Un test de contrat par fonction (entrée invalide, cas nominal, sortie du workspace refusée, délai, taille) + règle « désactiver par défaut toute fonction sans test ».
**Risque :** faible, tests uniquement. **Agents :** @05-testeur-domaine (owner), @11-codeur-fonctions, @16-runtime-engine-specialist.
**Séquencement :** après Jalon 4, **en même temps que §4.9**.

## §4.5 — Haute : volume de documentation

**Traité par l'étape 1** (US P1 inventaire `Guides/90-archive/INVENTAIRE.md`, P5 rangement + contrôle des liens en CI, P6 gouvernance : insight soldé → archivé, pas de nouveau fichier si une section existante convient). Aucun chantier supplémentaire à ouvrir ; les règles P6 s'applique dès leur validation.

## §4.6 — Moyenne : ADR « relations entre nodes » (flux vs capacité)

**Gains.** C'est la décision qui conditionne les connecteurs, les skills et MCP ; le modèle d'arête est tout juste stabilisé (G1-01) et chaque jalon qui s'en sert sans cette décision renchérit le coût futur. Deux familles de liens (flux / capacité), ports typés, jonction « attendre tout / première entrée », branche d'erreur.
**Faisabilité : S** — document de 1 à 2 pages, **aucun code**. À écrire avant J11 ou juste après le Jalon 4.
**Agents :** @09-architecte-applicatif (owner), @01-architecte-bdd, @15-architecte-bdd-j10.

## §4.7 — Moyenne : migrer React Flow 11 → 12 avant le Jalon 4

**Gains.** React Flow 12 apporte un composant d'indicateur d'état de node, exactement ce que le Monitoring Live (Jalon 4) change dans le rendu ; migrer après oblige à refaire le rendu, migrer avant coûte une fois.
**Faisabilité : M.** Lot dédié **sans fonctionnalité** ; risque principal = breaking changes React Flow 12 (API et styles) sur le canvas.
**Agents :** @06-frontend (owner), @18-canvas-supervision-ui.
**Séquencement :** entre Jalon 3 et Jalon 4 (audit §5 ordre 3).

## §4.8 — Moyenne : indicateurs globaux de la page Gestion (`/api/j10/overview`)

**Gains.** Bandeau « depuis votre dernière visite » (runs, erreurs, validations en attente, tokens, fichiers produits) alimenté par une route d'agrégation unique — la page de pilotage n'a pas encore ses indicateurs globaux (aucune route `/api/j10/overview` constatée).
**Faisabilité : M.** Route backend d'agrégation réutilisant les sources existantes (runs, artifacts, usage LLM) + bandeau front. Pas de 2e source de vérité.
**Agents :** @03-backend (owner route), @18-canvas-supervision-ui (bandeau), @16-runtime-engine-specialist.
**Séquencement :** après Jalon 4.

## §4.9 — Moyenne : runtime multi-outils / registre d'outils unique

**Gains.** Un agent autonome ne peut qu'appeler le web (`web_fetch`) ; les connecteurs (lot 6) n'ont de sens qu'avec un registre d'outils unique, commun au chat et au runtime.
**Faisabilité : L.** Registre d'outils + extension du runtime J10 au-delà de `web_fetch`. À planifier avec §4.4, après Jalon 4, **avant** les connecteurs persistants.
**Agents :** @16-runtime-engine-specialist (owner), @17-tim-triggers-specialist, @13-providers-llm.

## §4.10 — Basse

- **Modèles locaux refusés en mode autonome** (`LOCAL_MODEL_NOT_ALLOWED`) : cohérent avec ARC-1 #9 ; option à reconsidérer plus tard avec une liste d'hôtes autorisés. Pas de chantier maintenant.
- **Libellé `workflow_card_active`** (« Workflow actif » vs règle « Workflow Actuel ») : **S**, une clé i18n à renommer dans les 6 langues. À greffer sur n'importe quelle US UI.
- **COM en POC local** : décision actée ; couvert par l'honnêteté du README (US P0/P2 de l'étape 1) — ne pas communiquer COM comme fonctionnel.

---

## Séquencement proposé pour la clôture J10 (fusion de §5 de l'audit)

| Ordre | Chantier | Effort | Condition / dépendance |
|---|---|---|---|
| 1 | Étape 1 — vitrine doc/README (P0–P6, `backlog/J1-docs/`) | en cours, en attente validations | — |
| 2 | §4.2 ligne d'état dérivée | M | à ajouter au Jalon 3 |
| 3 | Jalon 3 (snapshots) → §4.7 React Flow 12 → Jalon 4 | M | séquentiel |
| 4 | §4.4 tests fonctions natives + §4.9 registre d'outils | M + L | après Jalon 4, avant connecteurs |
| 5 | §4.3 sécurité (L1→L4) | S–L | **avant toute persistance COM ou MCP** |
| 6 | §4.6 ADR relations entre nodes | S | avant J11 |
| 7 | §4.8 bandeau global Gestion | M | après Jalon 4 |
| 8 | J11-MEDIAS | — | après verdict @09 |

## Conditions de gate à inscrire au backlog de clôture J10

1. Aucune US « persistance backend COM » ni MCP tant que §4.3 (L1–L4) n'est pas soldé et revu @10-securite-audit.
2. ADR §4.6 rédigée avant toute US J11 qui s'appuie sur les arêtes.
3. §4.7 (React Flow 12) soldé avant le démarrage du Jalon 4.
4. Chaque US issue de cette analyse suit le format US-AGENTS avec DoD et tests ; §4.2 ne persisté **aucun** nouvel état.

## Arbitrages propriétaire (29/12/2026)

- **§4.2 validé**, avec cadrage renforcé : à traiter avec la première étape de **liaison entre nodes différents** et l'**intégration des nodes TIM avec les triggers et les états**. L'US devra imaginer des **use-cases simples et exhaustifs** (publié sans trigger armé, trigger armé sur workflow non publié, trigger désarmé après run, etc.) avant tout développement.
- **§4.3 validé** : la sécurité du système passe **avant** les nouveautés COM/MCP. C'est la **prochaine grande étape de réflexion**, probablement **liée à §4.4** : les fonctions natives en sandbox API sont en réalité probablement des **MCP qu'il faudra créer** → mener la réflexion §4.3 + §4.4 + §4.9 en un chantier commun « sécurité + registre d'outils/MCP ».
- **Jalon 3 validé** par l'architecte (gate Jalon 3, PR #174) : le séquencement §4.7 (React Flow 12) puis Jalon 4 peut être affiné en conséquence.
- **Étape 1 (documentation) en pause** : en attente de validations et implémentations avant la fin de J10. Captures faites : capture-1 à 4, 7, 8 dans `screenshots/` + preuves E2E `EZIM-G1-03/` (CRON/webhook) ; GIF du parcours et captures restantes (supervision run, validation humaine, badge runtime) reportés.
