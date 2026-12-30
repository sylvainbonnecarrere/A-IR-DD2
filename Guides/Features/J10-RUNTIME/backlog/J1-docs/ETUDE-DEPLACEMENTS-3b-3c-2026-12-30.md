---
statut: vivant
jalon: J10 (clôture — volet documentation, P5-b lots 3b/3c)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Étude d'impact — déplacements lots 3b (J10-RUNTIME) et 3c (J9-LLM)

> **Statut : ÉTUDE UNIQUEMENT — aucun déplacement effectué.** Demandée par le propriétaire (« 3b, 3c à étudier ») le 2026-12-30. Données collectées par `git grep` / `git ls-files` sur `origin/main` (head `c3644ba1`) + branche P5-b lots 1–2 (PR #192, verte en attente de merge).
>
> **Rappel des lots voisins** : 3a (vue d'ensemble) et 3d (sécurité/UX/suivi/insights) = **feu vert propriétaire** ; leur exécution est **conditionnée au merge de PR #192** (lots 1–2, gate `doc-links`) — voir §5.

## 1. Lot 3b — `Guides/Features/J10-RUNTIME/` → `Guides/10-runtime-j10/`

### Volumétrie (mesurée)

- **218 fichiers** dans l'arbre `Guides/Features/J10-RUNTIME/**`.
- **76 fichiers** référencent le chemin `Guides/Features/J10-RUNTIME` (hors `90-archive`).

### Références hors `Guides/` — les 20 fichiers à mettre à jour dans la même PR

| Catégorie | Fichiers | Criticité |
|---|---|---|
| **Gate CI** | `scripts/ci/guard-gateway-egress.mjs` (lit `runbook-j10-12-egress.md` + motif `insight-1x-*egress*.md` dans `insight/`) | **Bloquante** : le gate échoue si le runbook bouge sans mise à jour |
| **Lien utilisateur visible** | `components/workflow/J10RuntimePreparePanel.tsx` (URL GitHub `.../blob/main/Guides/Features/J10-RUNTIME/US-AGENTS/GATE-0-VALIDATION.md`) | **Haute** : lien cassé visible par l'utilisateur final ; l'URL `blob/main` devra pointer sur le nouveau chemin **après** merge |
| **Code backend** | `backend/src/services/j10/zeroSecretSerializer.service.ts` (livré PR #191), `backend/scripts/runtime/fake-llm-server.cjs`, `backend/README.md`, `backend/docker/gateway-egress-setup.sh` | Haute : commentaires/doc backend ; vérifier si lecture à l'exécution (fake-llm-server) |
| **Agents** | 10 fichiers `.vibe/prompts/*.agent.md` (01, 02, 03, 04, 05, 06, 07, 08, 11, 15…) | Moyenne : instructions agents — à mettre à jour sinon les agents suivront des chemins morts |
| **Docs utilisateur (P3)** | `docs/assets/README.md`, `docs/cas-usage/webhook-entrant.md`, `docs/fonctionnalites/declencheurs-tim.md` | Moyenne : mes pages P3 citent `preuves/EZIM-G1-03/` |
| **Interne Guides** | 38 fichiers `backlog/prompts-vibe/`, 4 `insight/`, 3 `backlog/`, 2 `backlog/J1-docs/` | Faible mais volumineux : auto-références à réécrire |

### Risques spécifiques

1. **Le motif `insight-1x-*egress*.md`** du gate egress : déplacer `insight/` sans adapter le motif dans `guard-gateway-egress.mjs` casse le gate CI.
2. **L'URL `blob/main`** dans `J10RuntimePreparePanel.tsx` : elle pointe sur `main` — le lien ne sera valide qu'**après** le merge du lot ; pendant la review de la PR, le lien 404. Mitigation : merger vite, ou utiliser une URL relative au repo.
3. **`zeroSecretSerializer.service.ts`** (PR #191, annexe A) : vérifier si le chemin y est lu à l'exécution ou seulement en commentaire — à confirmer avant lot.
4. **Volume** : 218 fichiers déplacés + 76 référents = PR grosse ; découper en sous-lots (ex. `preuves/` d'abord, puis `backlog/`, puis `US-AGENTS/`, puis racine) pour garder des reviews lisibles.

### Recommandation

Faisable **en 3–4 sous-PR** avec le gate `doc-links` (PR #192) comme filet. Condition préalable : merge de #192. Estimation relative : **L**. Ne pas lancer tant que les use-cases triggers (autre agent, en cours sur `J10-RUNTIME`) ne sont pas stabilisés — déplacer l'arbre pendant qu'un autre agent y travaille = conflits garantis. **Recommandation : planifier 3b APRÈS la livraison des use-cases triggers.**

## 2. Lot 3c — `Guides/Features/J9-LLM/` → `Guides/20-llm-j9/`

### Volumétrie (mesurée)

- **54 fichiers** dans l'arbre ; **37 fichiers** référencent le chemin (hors archive).

### Références hors `Guides/` — les 8 fichiers critiques

| Fichier | Nature du risque |
|---|---|
| `tests/unitaires/descriptorCapabilities.test.ts` | **Bloquant** : le test **lit** `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md` — échoue si le fichier bouge sans mise à jour dans la même PR (chemin protégé n°3) |
| `backend/src/migrations/009_agent_capabilities_backfill.ts` | **Bloquant potentiel** : une **migration** référence un chemin `Guides/Features/J9-LLM` — si le chemin est lu à l'exécution de la migration, le déplacer casse les installations qui rejouent les migrations. **À vérifier en priorité** (lecture du code de la migration) |
| `AGENTS.md` | Instruction projet prioritaire — référence `Guides/Features/J9-LLM/` (catalogue LLM) ; à mettre à jour dans la même PR |
| 5 × `.vibe/prompts/*.agent.md` (02, 03, 09, 13, 14) | Instructions agents |
| Interne | 14 `backlog/prompts-vibe/`, 3 `backlog/`, 3 prompts J10-RUNTIME qui citent J9-LLM, 2 `Guides/` racine, 1 `Guides/INSIGHTS/V2-STATE-INSIGHTS/`, 1 `J9-LLM/insight/` |

### Recommandation

**À traiter en dernier** des déplacements, en PR dédiée, après vérification du point migration 009. Si la migration lit le fichier à l'exécution, préférer **copier le fichier de spécification dans un emplacement stable hors `Guides/`** (ex. `backend/src/domain/llm/capabilities-specifiques.md`) et laisser le test pointer dessus — décision à arbitrer avec @01/@13. Estimation relative : **M–L**.

## 3. Constats de cadrage issus de l'inventaire (corrigent le découpage initial)

1. **Lot 3a réel = 1 seul fichier** : `Guides/ARCHITECTURE_GUIDE.md` (les rapports `RAPPORT-ARC-1/2` sont dans `J10-RUNTIME/` → lot 3b, pas 3a ; aucun dossier `adr/` n'existe encore — à créer en P6). Références à mettre à jour : 7 `.vibe/prompts/`, 2 README J10-RUNTIME, 1 TODO, l'index `Guides/README.md`.
2. **Lot 3d chevauche 3b/3c** : les `US-AGENTS/` et `prompts-vibe/` principaux sont sous `J10-RUNTIME/backlog/` (→ 3b) et `J9-LLM/backlog/` (→ 3c) ; les runbooks hors J10/J9 se réduisent à `INFRA-MONGOOSE-9/runbook-mongoose-9.md` (l'autre est sous J9-LLM → 3c) ; les liens « runbooks » de `docs/installation.md` parcours C visent des runbooks **J10-RUNTIME** (→ 3b, pas 3d). **Périmètre 3d réellement indépendant** : `Features/SECURITE/` → `30-securite/`, `Guides/UX/` → `40-ux/`, `Guides/TODO/` → `60-suivi/`, `Guides/INSIGHTS/` (racine) → `70-insights/`, `INFRA-MONGOOSE-9/runbook-mongoose-9.md` → `50-operations/`. Tout ce qui est sous `J10-RUNTIME/` et `J9-LLM/` est **exclu** de 3d (réservé 3b/3c).
3. **`Guides/Features/REFONTE/`** n'appartient à aucun lot approved : `scripts/ci/collect-ci-report.mjs` y cite `README.md` (chemin protégé n°2) — à arbitrer (lot dédié ou rester en place).

## 4. Conditions communes à tout lot de déplacement

1. Merge de **PR #192** préalable (gate `doc-links` en CI + arbre assaini).
2. Recensement des références (chemin exact + nom de fichier) **avant** `git mv`, mise à jour **dans la même PR**.
3. `node scripts/ci/check-doc-links.mjs --strict` vert avant push ; CI verte complète au head.
4. Accord explicite du propriétaire **par lot/sous-lot**.
5. Éviter les conflits avec les agents actifs : ne pas déplacer un arbre en cours de chantier (use-cases triggers sur J10-RUNTIME ; suivi zero-secret @02/@03).

## 5. Prochaine action proposée

1. **Propriétaire merge PR #192** (verte, mergeable) → je exécute **3a** (1 fichier + 11 références) puis **3d périmètre indépendant** (SECURITE, UX, TODO, INSIGHTS racine, runbook INFRA-MONGOOSE-9) en 2 PR dédiées.
2. **3b** : planifier après stabilisation des use-cases triggers ; découper en sous-PR (preuves → backlog → US-AGENTS → racine).
3. **3c** : après vérification du point migration 009 (@01/@03) et arbitrage de l'emplacement stable de `capabilities-specifiques.md`.
