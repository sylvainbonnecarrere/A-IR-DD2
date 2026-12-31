# Plan QA staging DoD §8 — chantier point 5 sécurité — 2026-12-31

**Statut :** à planifier avec **@09** (+ @04 pour L4 ops, @02 pour les points sécurité).
**Contexte :** tous les lots code sont mergés (L1 #205, H6(a,b) #207, L3 #208, L2 #209, L3b #210, H6(c) #211) ; L4 **non exécuté sur staging** (self-test **local** OK (Git Bash, machine Windows, 2026-12-31 — preuve `732fb8d8`)) — son replay est la §4 de ce plan (garde n°2). Cette QA est la **garde n°2** du verdict de déblocage §4.3 (`verdict-deblocage-4-3-2026-12-31.md`).

> **Principe issu de l'insight-59 §4** : les E2E backend (supertest) et les semi-E2E sur dev server (CSP Report-Only) **ne peuvent pas** attraper une régression CSP bloquante — le seul filet réel = **QA staging en CSP bloquante**. Tout changement de directive connect-src doit intégrer cette QA dans son DoD.

## 1. CSP bloquante en prod — topologie serving `frontend-dist`

- **Vérifier** que le document HTML servi en prod porte la CSP **bloquante** (`reportOnly = NODE_ENV !== 'production'` → en prod `reportOnly = false`) — le serving `frontend-dist` en prod doit appliquer la CSP au document servi, pas seulement aux réponses API.
- **Vérifier** l'absence de violation au startup en prod (Monaco ESM bundlé, plus de CDN jsdelivr/eval — insight-57) : console navigateur sans violation CSP bloquante.
- **Vérifier** l'éditeur Monaco en prod : chargement ESM local, workers fonctionnels, **zéro origine CDN** dans `script-src`.
- **Vigilance dev** : violation CSP eval au startup en dev (Report-Only) — tracée, sans effet bloquant.

## 2. connect-src scopé — dans les DEUX sens (insight-59)

Lister dans le code **tous les endpoints réseau du front** avec leurs URLs effectives, puis vérifier la couverture directive × endpoint **dans les deux sens** :

| Endpoint front | URL effective | Attendu en prod (CSP bloquante) |
|---|---|---|
| Temps réel socket.io | same-origin + ws/wss loopback scopés | connecté, pas de violation |
| SSE (streams LLM/runs) | same-origin | connecté, pas de violation |
| LLM locaux | `localhost` / `127.0.0.1` / `[::1]` | couverts par les sources actées (`http://[::1]:*`) |
| `webSocketService.ts:117` | **hardcodé `http://localhost:3001`** | ⚠️ à rendre same-origin/`API_BASE_URL` en prod (suivi séparé hors L3b — **bloquant pour la QA prod si non corrigé**) |

- **Sens 1 (autorisé → couvert)** : chaque endpoint autorisé par le front doit être couvert par la directive (sinon bloqué en CSP bloquante).
- **Sens 2 (bloqué → interdit)** : schémas nus `ws:`/`wss:` interdits, hors-allowlist refusés par la gate `guard-csp-connect-src.mjs`.
- **Filet unitaire complément** : verrouiller l'**ensemble exact** des tokens de la directive sur le header (allowlist equality).

## 3. web_fetch — publication + runtime (H6 a,b,c)

- **Publication** : graphe avec agent web_fetch scopé graphe V2 câblé → publication acceptée ; capability web_fetch **sans** `webSearchParams` → **422 `WEB_FETCH_GUARDRAILS_MISSING` actionnable** dans l'UI (`WebSearchParamsModal`).
- **Runtime** : `web_fetch` refusé `WEB_FETCH_NOT_ALLOWED` sans allowlist (couche runtime fail-closed, US-J10-06) — vérifier sur un run réel en staging.
- **Test croisé** : même état graphe → **même verdict** sur les chemins releases/activate + use case `isActive`.

## 4. L4 egress staging (ops @04)

- Exécuter l'install sur l'hôte staging Linux : `sudo backend/docker/gateway-egress-setup.sh` puis `--check` → attendu `CHECK OK` exit 0 (preuve staging à joindre ; le self-test local `732fb8d8` ne suffit pas).
- Commandes : `sudo backend/docker/gateway-egress-setup.sh` puis `--check`, restart gateway.

## 5. Auth endpoints locaux en prod (note @02 #205)

- Positionner **`LOCAL_ENDPOINTS_REQUIRE_AUTH=true`** en prod **avant redémarrage** (obligatoire en mode `dedicated`, fail-closed exit 1 sinon).
- Vérifier en staging : `/api/local-llm/*` et `/api/lmstudio/*` sans token → **401**.

## 6. Critères de sortie

- [ ] CSP bloquante appliquée au document servi en prod, zéro violation startup, Monaco ESM sans CDN.
- [ ] connect-src : temps réel + SSE + LLM locaux fonctionnels en CSP bloquante, dans les DEUX sens.
- [ ] web_fetch : 422 actionnable en publication + refus runtime fail-closed + test croisé cohérent.
- [ ] L4 self-tests verts sur staging.
- [ ] `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod, routes locales 401 sans token.
- [ ] Avis écrit @02/@03/@10 de la revue groupée (`revue-groupee-point5-securite-2026-12-31.md`).

→ Ces critères lèvent les **deux gardes** du verdict de déblocage §4.3 soumis à l'arbitrage @09.
