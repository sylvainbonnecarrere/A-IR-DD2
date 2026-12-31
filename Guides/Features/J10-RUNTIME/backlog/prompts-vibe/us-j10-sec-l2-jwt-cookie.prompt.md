# Prompt Vibe — Handoff chantier sécurité : lot suivant L2 (JWT localStorage → cookie HttpOnly)

> **PRÊT — à lancer après merge de la PR lot L3** (PR #208, insight-57).
> **Agents :** @02-sécurité (**owner**), @03-backend, @06-frontend, @09 (verdict/merge).
> Une branche = une PR = une session, ordre fixe du chantier : L1 ✅ → H6(a,b) ✅ → L3 ✅ → **L2** → L4 (ops).

## 0. État de départ

- **Lot L3 livré** : Monaco bundlé ESM local (`services/monacoSetup.ts`, plus de loader AMD CDN/`eval`) ; CSP **bloquante en prod uniquement** (helmet `reportOnly = NODE_ENV !== 'production'`, `server.ts`), dev/preview Report-Only ; spec J7 semi-E2E transformée en vrai filet (503 sur toute requête CDN). Voir `insight-57-sec-l3.md` et `recommandations-sec-l3-2026-12-31.md`.
- **Lot L3b (hors L3)** : scoping de `connect-src ws:`/`wss:` broad — lot séparé après L3, revue @02.

## 1. Mission — LOT L2 UNIQUEMENT : JWT localStorage → cookie HttpOnly

Référentiels : prompt maître `backlog/prompts-vibe/us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` (§0 tableau L2) + script `launch-point5-securite-l1-l4-h6.md`.

1. `git fetch origin && git checkout main && git pull --ff-only`, vérifier que la PR L3 (#208) est **mergée** et la CI main verte ;
2. créer la branche `vibe/sec-l2-<suffix>` depuis main à jour (worktree séparé par lot) ;
3. **L2 (3c)** : JWT en `localStorage` (`auth_data_v1`) → **cookie HttpOnly** — point dur : impacte tout le front auth, les guests `sessionStorage`, les tests E2E (`initAuth` via localStorage → à migrer vers cookie dans les specs) ;
4. Fichiers repérés : `contexts/AuthContext.tsx`, `utils/authSessionStorage.ts`, `services/arcLLMService.ts` + tous les `localStorage.auth_data_v1` ;
5. **Migration douce** : re-login, **fallback guest préservé** (`sessionStorage` secrets guest, wipe on `pagehide`).

Contraintes communes : PR ready-for-review dès le 1er push, CI verte au head, revue @02 (owner) + verdict @09, merge sur autorisation explicite @09, **zero-secret absolu** (L2 renforce : aucun secret côté navigateur/localStorage), contrats additifs sans défaut zod, `index.html` jamais modifié (hashes CSP inline), locks non touchés.

## 2. Livrables attendus (par lot)

1. `backlog/recommandations-sec-l2-<date>.md` ;
2. insight §10 `insight-<n>-sec-l2.md` + ligne §10 du backlog ;
3. prompt de handoff lot suivant (**L4 — pare-feu egress staging**, purement ops : `backend/docker/gateway-egress-setup.sh` + `--check`, restart gateway, rejouer QA L3 runbook §7) + ligne `prompts-vibe/README.md` ;
4. TODO `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` : cocher L2 avec n° de PR.

## 3. Fin de chantier

En fin de chantier (L1–L4 + H6 + L3b soldés) : revue groupée @02/@03/@10 + synthèse pour débloquer le chantier COM/MCP (§4.3/§4.4/§4.9).
