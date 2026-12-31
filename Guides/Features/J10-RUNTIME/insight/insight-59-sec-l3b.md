# Insight-59 — LOT L3b sécurité : scoping CSP connect-src (schémas ws/wss loopback)

**Contexte :** chantier point 5 @09 (L1-L4/H6), sous-lot L3b — une PR (#210).
Branche `vibe/sec-l3b-2026-12-31` (base main `84e799ce` post-#209).
Voir `backlog/recommandations-sec-l3b-2026-12-31.md`.

## §10 — Règles notées (réutilisables)

### 1. Un schéma nu `ws:`/`wss:` dans une CSP = canal d'exfiltration any-host

- **Pattern** : `connect-src ws: wss:` autorise la page à ouvrir des websockets vers **n'importe quel hôte** — exfiltration de données par canal websocket même sans XSS déclaré. Fix : sources ws/wss **scopées par hôte** (loopback ici), jamais de schéma nu.
- **Le matching `'self'` ≠ websockets cross-origin** : `'self'` ne couvre QUE le same-origin. Un client temps réel codé en dur sur une URL cross-origin (`io('http://localhost:3001')` → `ws://localhost:3001`, `services/webSocketService.ts:117`) n'est couverts par AUCUN `'self'` — il faut des sources ws explicites par hôte.
- **Le matching de schéma `http:` source → `ws:` URL n'est pas fiable** entre navigateurs (upgrades CSP3 dans un sens seulement, support CSP2/CSP3/Safari variable) — ne jamais compter dessus : énumérer les sources ws exactes.
- **Gare au gap inverse** : une directive qui ne couvre pas un hôte que le front autorise (ex. `[::1]` dans `LOCAL_LOOPBACK_HOSTS`) **bloque** ces appels en CSP bloquante — auditer dans les DEUX sens (ce qui est autorisé vs ce qui est couvert).

### 2. Une proposition de scoping CSP doit être vérifiée contre le code réel AVANT implémentation

- La proposition « `'self'` couvre ws/wss same-origin en pratique » était **fausse pour cette app** : le seul client websocket du front est cross-origin codé en dur. La revue @02 a produit un **amendement bloquant** (sources ws loopback explicites + `http://[::1]:*`) au lieu d'une validation — la directive actée @09 a suivi l'amendement.
- Règle : avant d'acter un scoping CSP, lister dans le code **tous les endpoints réseau du front** (socket.io, SSE, fetch directs, workers) avec leurs URLs effectives, et vérifier la couverture directive × endpoint dans les DEUX sens.

### 3. Gate CI par allowlist stricte dans les DEUX sens

- Un gate de scoping CSP doit refuser **à la fois** les entrées interdites (schémas nus, hors allowlist) **et** les entrées actées manquantes — une allowlist à sens unique laisse passer la régression par omission. Self-test avec hits contrôlés des deux catégories (convention dépôt : exit 1 = hit bloqué).
- Périmètre du gate = le fichier de la directive PROD uniquement ; ne pas étendre aux directives dev Report-Only (volontairement larges, sans effet bloquant).

### 4. Filet de test : une régression CSP connect-src n'est visible que dans un navigateur en CSP bloquante

- Les E2E backend (supertest) et les semi-E2E sur dev server (Report-Only) **ne peuvent pas** attraper une régression `connect-src` : en Report-Only les violations sont rapportées, pas bloquées. Le seul filet réel = **QA staging DoD §8 en CSP bloquante** (temps réel socket.io, SSE, LLM locaux). Tout changement de directive connect-src doit intégrer cette QA dans son DoD.
- Test unitaire possible en complément : verrouiller l'**ensemble exact** des tokens de la directive sur le header (allowlist equality), ce qui détecte toute dérive sans navigateur.
