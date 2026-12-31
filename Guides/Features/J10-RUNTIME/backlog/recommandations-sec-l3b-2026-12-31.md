# Recommandations — LOT L3b sécurité : scoping CSP connect-src — 2026-12-31

**Branche :** `vibe/sec-l3b-2026-12-31` · **PR :** #210 · **Chantier :** point 5 @09 L1-L4/H6 (worktree séparé `worktree-sec-l3b`, base main `84e799ce` post-#209).

## 1. Ce qui a été livré

### Directive `connect-src` scopée (serveur.ts uniquement)

- **Avant** (`backend/src/server.ts`, helmet) : `["'self'", 'ws:', 'wss:', 'http://localhost:*', 'http://127.0.0.1:*']` — les schémas nus `ws:`/`wss:` ouvraient un **canal d'exfiltration websocket vers n'importe quel hôte**.
- **Après (directive actée @09 + amendement @02)** :
  ```
  ["'self'", 'ws://localhost:*', 'ws://127.0.0.1:*', 'wss://localhost:*', 'wss://127.0.0.1:*',
   'http://localhost:*', 'http://127.0.0.1:*', 'http://[::1]:*']
  ```
- **Pourquoi les sources ws/wss loopback sont INDISPENSABLES** (amendement @02 de la proposition initiale « `'self'` seul ») :
  - le client socket.io du front est **codé en dur** sur `io('http://localhost:3001')` (`services/webSocketService.ts:117`) → connexion `ws://localhost:3001` **cross-origin** depuis n'importe quelle origine de page — `'self'` ne peut jamais la couvrir ;
  - le matching de schéma `http:` source → `ws:` URL n'est pas garanti entre navigateurs (upgrades CSP3 dans un sens seulement) — les sources ws explicites éliminent l'ambiguïté.
- **`http://[::1]:*`** comble un gap pré-existant : le front autorise `[::1]` comme hôte LLM local (`utils/localEndpointValidation.ts` `LOCAL_LOOPBACK_HOSTS`) mais connect-src ne le couvrait pas — ces appels seraient **bloqués** en CSP bloquante.
- **Jamais** `https:` broad, jamais `'unsafe-eval'`, `index.html` intact, dev/preview Report-Only inchangés (`vite.config.ts` non touché — sa directive large n'a aucun effet bloquant), locks non touchés.

### Gate CI anti-régression (nouveau)

- `scripts/ci/guard-csp-connect-src.mjs` : refuse tout schéma nu `ws:`/`wss:`/`http:`/`https:`, `'unsafe-eval'`, toute entrée **hors allowlist actée @09** et toute entrée actée **manquante** (allowlist stricte dans les deux sens — toute ouverture au-delà nécessite un arbitrage @09) ; `--self-test` avec hits contrôlés (convention dépôt : exit 1 = hit bloqué).
- Wiring : job `CSP connect-src` dans `.github/workflows/security.yml` + scripts `audit:gate:csp-connect-src` / `:self-test` dans `package.json`.
- Le gate cible `server.ts` UNIQUEMENT (la directive dev/preview de `vite.config.ts` est hors scope, Report-Only).

### Test backend

- `backend/src/__tests__/csp-report-only.test.ts` : nouvelle describe **L3b** — allowlist exacte verrouillée sur le header CSP (tokens exacts, schémas nus absents, ensemble égal à l'acté). 3/3 verts.

## 2. Vérifications

- Gate PASS + self-test OK (4 hits contrôlés bloqués) en local.
- Test backend `csp-report-only` : **3/3 verts** (Mongo local).
- tsc backend + prettier/eslint : à confirmer par la CI (jobs Backend Tests, Hygiene Gate, Security).
- **QA staging DoD §8 avec CSP bloquante = SEUL filet réel** : chat temps réel (socket.io `ws://localhost:3001`), chat SSE, LLM locaux (localhost + 127.0.0.1 + `[::1]`). Les E2E backend et les semi-E2E sur dev server (Report-Only) ne peuvent pas attraper une régression `connect-src`.
- Rappel topologie (tracé en revue L3) : la directive helmet ne s'applique qu'aux réponses servies par le backend — en prod, identifier quel serveur sert le document SPA.

## 3. Sort

PR #210 ready-for-review au 1er push ; CI verte au head ; revue @02 (owner) + verdict @09 ; merge sur « Go pour N » uniquement. Prochains lots restants : **H6(c)** (revue @02 obligatoire avant code) et **L4** (ops egress staging).
