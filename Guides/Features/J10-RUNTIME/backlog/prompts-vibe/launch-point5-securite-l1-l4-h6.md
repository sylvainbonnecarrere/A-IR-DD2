# Script de lancement — Point 5 @09 : chantier sécurité L1–L4 + H6

**Rédigé le 2026-12-31 par @09 après merge #203 (`60e338c`).** Chantier TIM soldé → point 5 **DÉBLOQUÉ**.
Prompt maître (à copier-coller dans chaque session Vibe) :
`Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-sec-l1-l4-h6-chantier-securite.prompt.md`.

## 0. Prérequis (tous soldés au 2026-12-31)

- [x] Chantier TIM bloquant → PR #203 mergée `60e338c` (insight-53)
- [x] Dette Prettier → PR #197 mergée `1ade9d2` (gate `format:changed` ne bloque plus)
- [x] Dette deps high (ws/js-yaml) → PR #204 mergée `8382f7b` (audits 0 high/0 critical)
- [x] Annexe A zero-secret (lecture transcript) → PR #191 mergée `c26fae1` + revue @02 VALIDATION
- [x] 429 lectures + bouton S → PR #193 mergée `8775ea0` + revue @02 VALIDATION
- [ ] **Use-cases triggers PM/QA (point 6)** — reco propriétaire à venir ; **J11-MEDIAS ne s'ouvre pas avant** (décision @09 actée)

**Base de départ :** `main` courante — au 2026-12-31 = `6b68508`. Toujours partir de `origin/main` à jour :

```bash
git checkout main && git pull --ff-only && git rev-parse --short origin/main
```

## 1. Règle du chantier

- **Un lot = une branche = une PR = une session Vibe** (lancée par le propriétaire), ordre fixe :
  **L1 → H6(a,b) → L3 → L2 → L4** (L4 = ops staging, peut tourner en parallèle, hors PR code).
- PR **ready-for-review dès le 1er push** ; **CI verte au head** (`gh pr checks <N>` = 37 pass / 1 skipping / 0 fail) avant tout merge.
- Revue **@02-sécurité (owner)** sur chaque lot + **verdict @09** (commentaire PR) ; merge **uniquement sur autorisation explicite @09** (« Go pour … » / « merge #N » / « Je valide »). Jamais de push direct de code sur main.
- Zéro-secret absolu (`AGENTS.md` §4), CSP jamais affaiblie (`'unsafe-eval'` interdit), contrats additifs sans défaut zod, locks npm 10 uniquement si inévitable (+ dual gate ×4), `index.html` jamais modifié (hashes CSP).
- Le lot suivant ne démarre que quand le précédent est **mergé sur main** et sa CI main verte.

## 2. Lancer un lot (commandes @09, une fois par lot)

Remplacer `<n>` par le lot (l1, h6, l3, l2, l4) et `<suffix>` par un suffixe daté (ex. `2026-12-31`) :

```bash
# 1. Branche depuis main à jour
git checkout main && git pull --ff-only
git checkout -b vibe/sec-<n>-<suffix>

# 2. Lancer la session Vibe (propriétaire) avec le prompt maître + le lot courant, ex. :
#    "Lot L1 UNIQUEMENT — branche vibe/sec-l1-2026-12-31.
#     Prompt : Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-sec-l1-l4-h6-chantier-securite.prompt.md
#     Agents : @02 owner, @03, @06, @10 revue, @09 verdict. Une seule PR, ready-for-review au 1er push."
```

## 3. Boucle revue / merge (par @09, à chaque livraison)

```bash
git fetch origin
N=<numéro de PR du lot>
gh pr view $N --json headRefOid,state,title,changedFiles   # PR ready-for-review, head noté
# attendre la CI au head :
gh pr checks $N                                            # 37 pass / 1 skipping / 0 fail attendu
# revue : diff + insight §10 + recommandations → commentaire verdict @09 sur la PR
# (revue @02-sécurité déposée en commentaire par l'agent owner — vérifier sa présence)
# merge sur autorisation explicite @09 :
git checkout main && git pull --ff-only
git merge origin/vibe/sec-<n>-<suffix> --no-ff -m "Merge PR #$N: lot <N> …" && git push origin main
# post-merge : §10 backlog + TODO reste-a-faire (cocher le lot) en commit docs sur main
# vérifier CI main verte au nouveau head avant de lancer le lot suivant
```

## 4. Tableau des lots (à remplir au fil de l'eau)

| Ordre | Lot | Branche | Scope (rappel prompt §0) | Revue | PR | Statut |
|---|---|---|---|---|---|---|
| 1 | **L1** | `vibe/sec-l1-2026-12-31` | 3a : `POST /api/llm-configs` refuse `apiKey` (422/400 documenté, chemin canonique = vault) ; 3b : auth obligatoire routes local-llm/lmstudio + `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en `dedicated` | @02 owner + @09 | **#205** | ✅ mergée `21b41a8` — revue @02 VALIDATION + verdict @09 VALIDÉ, CI 37/1/0 au head `75eaec9` |
| 2 | **H6** | `vibe/sec-h6-<suffix>` | (a) capability 'Web Fetch Tool' sans `webSearchParams` non attribuée par défaut ; (b) 422 `WEB_FETCH_GUARDRAILS_MISSING` actionnable en UI ; (c) scoping aux agents utilisant réellement web_fetch — **revue @02 obligatoire avant (c)** | @02 owner (obligatoire sur c) + @09 | **#207** | ◐ (a,b) mergés `dd23f4d` — **(c) scoping restant, revue @02 obligatoire avant** |
| 2b | **H6(c)** (scoping web_fetch) | `vibe/sec-h6c-2026-12-31` | Scoping du garde-fou aux agents utilisant **réellement** web_fetch dans le graphe — **revue @02-sécurité OBLIGATOIRE avant toute implémentation** | @02 owner (bloquant) + @09 | ✅ mergé `ccffe1d` (PR #211, verdict @09 #issuecomment-8261995980) | ☑ |
| 3 | **L3** | `vibe/sec-l3-csp` | CSP bloquante **prod seule** (jamais `unsafe-eval`, `index.html` intouchable) + Monaco **ESM bundlé** (jamais CDN jsdelivr ; cf. #148) | @02 owner + @09 | **#208** | ✅ mergée `28926d4` — CI 37/1/0 head `1a7f85a`, revue @02 VALIDATION + verdict @09 VALIDÉ. L3b (scoping connect-src) = lot séparé après, revue @02 |
| 3b | **L3b** (scoping connect-src) | `vibe/sec-l3b-2026-12-31` | Scoping `connect-src` : amendement @02 endossé (#issuecomment-8254751719) — `'self'` + `ws://localhost:*`, `ws://127.0.0.1:*`, `wss://localhost:*`, `wss://127.0.0.1:*`, `http://localhost:*`, `http://127.0.0.1:*`, `http://[::1]:*` + gate CI anti-schéma-nu + QA staging DoD §8 | @02 owner + @09 | ✅ mergé `0698c2c` (PR #210, verdict @09 #issuecomment-8262316895) | ☑ |
> **Arbitrage @09 (2026-12-31) — proposition APPROUVÉE avec conditions** : remplacer `ws:`/`wss:` broad par `'self'` (CSP3 : `'self'` couvre ws/wss same-origin) en gardant `http://localhost:*` + `http://127.0.0.1:*` (US-SEC-06 LLM locaux) ; **jamais** de `https:` broad ni `*` ; condition : prod servie same-origin (vigilance n°1 tracée — si split-origin, ajouter l'origine API explicitement) ; CI dev = Report-Only donc QA staging reste le filet de la CSP bloquante ; revue @02 obligatoire avant implémentation ; conflit `server.ts` avec L2 (cookie) attendu → hunks disjoints, résolu au rebase par @09.

> **Arbitrage @09 (2026-12-31, après revue @02 #issuecomment-8254751719) — AMENDEMENT @02 ENDOSSÉ, bloquant avant implémentation** : les faits sont vérifiés (`webSocketService.ts:117` = `io('http://localhost:3001')` codé en dur → ws cross-origin, `'self'` ne peut jamais le couvrir ; `localEndpointValidation.ts:37` autorise `[::1]` comme hôte LLM local mais connect-src ne le couvrait pas). Directive prod cible : `connectSrc: ["'self'", 'ws://localhost:*', 'ws://127.0.0.1:*', 'wss://localhost:*', 'wss://127.0.0.1:*', 'http://localhost:*', 'http://127.0.0.1:*', 'http://[::1]:*']`. Conditions : gate CI refusant tout schéma nu `ws:`/`wss:` dans la directive prod ; QA staging DoD §8 = seul filet réel (CI dev Report-Only) ; jamais `https:` broad, jamais `'unsafe-eval'`, `index.html` intact, dev/preview Report-Only inchangés. Suivi tracé : `webSocketService.ts:117` en dur `localhost:3001` doit devenir same-origin/API_BASE_URL en prod (point séparé, hors L3b).
| 4 | **L2** | `vibe/sec-l2-2026-12-31` | JWT `localStorage` → **cookie HttpOnly** (holder mémoire + purge legacy, hydratation `/api/auth/me`, `withCredentials`, locks non touchés) | @02 owner + @09 | **#209** | ✅ mergée `b009db9` — CI 37/1/0 head `0c72433`, verdict @09 VALIDÉ #issuecomment-8257825799 |
| 5 | **L4** | `vibe/sec-l4-<suffix>` (ops) | Egress staging, 2 commandes : `sudo backend/docker/gateway-egress-setup.sh` puis `--check`, restart gateway, rejouer QA L3 runbook §7 — poste staging, hors PR code | @04 + @09 | ◐ local Docker Desktop : Option A non applicable (pas de docker0 dans la VM) — L4 sur hôte staging Linux uniquement ; fail-closed local OK | ☐ |

## 5. Fin de chantier (quand L1–L4 + H6 sont tous mergés)

1. Revue groupée **@02/@03/@10** + synthèse écrite pour débloquer le chantier COM/MCP (§4.3/§4.4/§4.9 du rapport de faisabilité).
2. Mise à jour §10 + TODO (condition non-négociable §4.3 cochée).
3. Ensuite seulement : point 6 **use-cases triggers PM/QA** (reco propriétaire) — **avant J11-MEDIAS** (décision @09 actée).
