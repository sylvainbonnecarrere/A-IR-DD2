# ▶️ LANCEMENT SESSION Vibe LOCALE — LOT L2 (JWT localStorage → cookie HttpOnly)

**Chantier point 5 sécurité · lot L2 · à lancer MAINTENANT (L1 ✅ #205, H6(a,b) ✅ #207, L3 ✅ #208).**
Tout se fait **en local** (Vibe Desktop, repo `C:\AITest\A-IR-DD2\PersistAIRDD2`). Aucune donnée ne part vers un agent cloud.

## 0. Préparation (terminal local, AVANT d'ouvrir la session)

```bash
cd C:\AITest\A-IR-DD2\PersistAIRDD2
git fetch origin
git checkout main && git pull --ff-only
git rev-parse --short origin/main        # attendu : f7c8900 (ou plus récent, CI main verte)
# worktree séparé par lot (ne touche pas ton arbre principal) :
git worktree add ..\worktree-sec-l2 -b vibe/sec-l2-2026-12-31 main
cd ..\worktree-sec-l2
```

Ouvre ensuite **Vibe Desktop sur le dossier `..\worktree-sec-l2`** → nouvelle session.

## 1. Texte à copier-coller dans la session

> Lot **L2 UNIQUEMENT** — branche `vibe/sec-l2-2026-12-31`, base main `f7c8900` (L1 #205, H6(a,b) #207, L3 #208 mergées, CI main verte).
>
> Lis d'abord le handoff : `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-sec-l2-jwt-cookie.prompt.md` et le prompt maître `us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` (§0 tableau lot L2) + le script `launch-point5-securite-l1-l4-h6.md`.
>
> **Mission :** JWT en `localStorage` (`auth_data_v1`) → **cookie HttpOnly** (point dur). Fichiers repérés : `contexts/AuthContext.tsx`, `utils/authSessionStorage.ts`, `services/arcLLMService.ts` + tous les `localStorage.auth_data_v1`. Migration douce (re-login), **fallback guest `sessionStorage` préservé** (wipe on `pagehide`). Specs E2E `initAuth` à migrer vers cookie.
>
> **Rôles dans cette session :** @02-sécurité (owner), @03-backend, @06-frontend, @10-securite-audit (revue). @09 = arbitre externe (moi) : verdict + merge après livraison.
>
> **Contraintes non négociables :** PR **ready-for-review dès le 1er push** ; CI verte au head (`gh pr checks` = 37 pass / 1 skipping / 0 fail) avant merge ; revue **@02** déposée en commentaire PR + verdict @09 ; merge UNIQUEMENT sur autorisation explicite @09 (« Go pour N ») ; **zéro-secret absolu** — après L2 aucun token/secret en localStorage/sessionStorage navigateur ; contrats additifs, champs optionnels SANS défaut zod ; `index.html` jamais modifié (hashes CSP) ; locks non touchés (ou regen **npm 10 uniquement** + dual gate ×4) ; erreurs console navigateur bloquantes (DoD §8).
>
> **Docs : tu ne modifies QUE ta ligne** dans `j10-backlog.md` §10, `J10-RUNTIME-reste-a-faire.md`, `prompts-vibe/README.md`, `launch-point5-securite-l1-l4-h6.md` (ligne L2) — @09 fusionne les conflits au rebase.

## 2. Livrables obligatoires en fin de lot

1. `backlog/recommandations-sec-l2-2026-12-31.md`
2. `insight/insight-<n>-sec-l2.md` (≥1 règle §10) + ligne §10
3. Handoff lot suivant (L4 ops) `prompts-vibe/us-j10-sec-l4-*.prompt.md` ou note + ligne README
4. TODO : ligne L2 cochée avec n° de PR
5. PR ouverte, ready-for-review, branche `vibe/sec-l2-2026-12-31`, titre clair, description avec preuves (tests, tsc, eslint, prettier, CI head)

## 3. Côté @09 (moi) à la livraison

Tu me signales la PR ici → je fais revue @09 (CI head + diff + insight §10 + revue @02) → verdict en commentaire → j'attends « Go pour N » → merge `--no-ff` sur main + push + §10/TODO/script à jour + vérif CI main.

## 4. Nettoyage après merge

```bash
cd C:\AITest\A-IR-DD2\PersistAIRDD2
git worktree remove ..\worktree-sec-l2 --force   # après merge de la PR
git branch -D vibe/sec-l2-2026-12-31              # branche distante supprimée côté GitHub au merge
```
