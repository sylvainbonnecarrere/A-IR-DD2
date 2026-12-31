# ▶️ LANCEMENT SESSION Vibe LOCALE — LOT L3b (scoping connect-src CSP)

**Chantier point 5 sécurité · sous-lot L3b · peut tourner EN PARALLÈLE de L2** (code disjoint : `server.ts` CSP vs auth front/back). Tout en local.

## 0. Préparation (terminal local, AVANT d'ouvrir la session)

```bash
cd C:\AITest\A-IR-DD2\PersistAIRDD2
git fetch origin
git checkout main && git pull --ff-only
git rev-parse --short origin/main        # attendu : f7c8900 (ou plus récent, CI main verte)
git worktree add ..\worktree-sec-l3b -b vibe/sec-l3b-2026-12-31 main
cd ..\worktree-sec-l3b
```

Ouvre **Vibe Desktop sur `..\worktree-sec-l3b`** → nouvelle session.

## 1. Texte à copier-coller dans la session

> Lot **L3b UNIQUEMENT** — branche `vibe/sec-l3b-2026-12-31`, base main `f7c8900` (L1 ✅ #205, H6(a,b) ✅ #207, L3 ✅ #208 mergées).
>
> Référentiels : prompt maître `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` + `launch-point5-securite-l1-l4-h6.md` (ligne 3b) + `insight-57-sec-l3.md` (L3 livrée : CSP bloquante prod seule, connect-src broad conservé volontairement).
>
> **Mission :** scoping de la directive CSP `connect-src` actuellement `["'self'", 'ws:', 'wss:', 'http://localhost:*', 'http://127.0.0.1:*']` (`backend/src/server.ts`, helmet) → remplacer les schémas larges `ws:`/`wss:` par same-origin (`'self'` couvre ws/wss same-origin en pratique — vérifier) en gardant le loopback explicite pour les LLM locaux (règle US-SEC-06 : `http://localhost:*`, `http://127.0.0.1:*`, sans clé). Ne JAMAIS rouvrir au-delà (pas de `https:` broad). Ne touche QUE `server.ts` (directive connect-src) + tests/gate CSP associés (`scripts/ci/guard-csp-hashes.mjs` ne doit pas casser) + docs de la directive.
>
> **Rôles :** @02-sécurité (owner, **revue @02 OBLIGATOIRE** sur la proposition de scoping avant implémentation), @03-backend, @09 arbitre externe.
>
> **Contraintes :** PR ready-for-review au 1er push ; CI 37/1/0 au head ; revue @02 + verdict @09 ; merge sur « Go pour N » uniquement ; zéro-secret absolu ; jamais `'unsafe-eval'` ; `index.html` jamais modifié ; locks non touchés ; E2E (WebSocket temps réel, chat SSE, LLM locaux) doivent rester verts — toute régression connect-src = bloquant.
>
> **Docs : ta ligne uniquement** (ligne 3b du script de lancement, §10, TODO, README) — @09 fusionne au rebase.

## 2. Livrables

1. `backlog/recommandations-sec-l3b-2026-12-31.md`
2. `insight/insight-<n>-sec-l3b.md` + ligne §10
3. TODO ligne L3b cochée + ligne script de lancement + README
4. PR ready-for-review `vibe/sec-l3b-2026-12-31` avec preuves

## 3. Côté @09 à la livraison

Revue @09 (CI head + diff + insight + revue @02) → verdict → « Go pour N » → merge + docs + CI main.

## 4. Nettoyage après merge

```bash
cd C:\AITest\A-IR-DD2\PersistAIRDD2
git worktree remove ..\worktree-sec-l3b --force
git branch -D vibe/sec-l3b-2026-12-31
```
