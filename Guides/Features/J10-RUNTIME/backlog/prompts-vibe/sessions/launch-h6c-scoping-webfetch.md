# ▶️ LANCEMENT SESSION Vibe LOCALE — LOT H6(c) (scoping garde-fou web_fetch)

**Chantier point 5 sécurité · sous-lot H6(c) · mode « PROPOSITION D'ABORD » — revue @02 bloquante avant tout code.** Tout en local.

## 0. Préparation (terminal local)

```bash
cd C:\AITest\A-IR-DD2\PersistAIRDD2
git fetch origin
git checkout main && git pull --ff-only
git rev-parse --short origin/main        # attendu : f7c8900 (ou plus récent, CI main verte)
git worktree add ..\worktree-sec-h6c -b vibe/sec-h6c-2026-12-31 main
cd ..\worktree-sec-h6c
```

Ouvre **Vibe Desktop sur `..\worktree-sec-h6c`** → nouvelle session.

## 1. Texte à copier-coller dans la session

> Lot **H6(c) UNIQUEMENT** — branche `vibe/sec-h6c-2026-12-31`, base main `f7c8900`. Contexte : H6(a,b) livrés et mergés (#207) — `Web Fetch Tool` non attribuée par défaut sans `webSearchParams` (fallback prototype uniquement) + 422 `WEB_FETCH_GUARDRAILS_MISSING` actionnable en UI (`J10WebFetchGuardrailsError`). Voir `insight-56-sec-h6.md` + `recommandations-sec-h6-2026-12-31.md`.
>
> **Prompt dédié à suivre : `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-sec-h6c-scoping-webfetch.prompt.md`** (phase 1 = proposition + revue @02 bloquante, phase 2 = implémentation après validation). Référentiels : prompt maître `us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` (§0 lot H6 point c) + `launch-point5-securite-l1-l4-h6.md` (ligne 2b + arbitrages).
>
> **Mission H6(c) :** scoping du garde-fou `validateWebFetchGuardrails` (`backend/src/validators/workflow-validator.ts`, règle US-J9-05) aux agents/instances utilisant **réellement** l'outil `web_fetch` dans le graphe V2 du workflow (et non plus à toute instance portant la capability) — à condition que cela ne permette aucune régression de fuite (garde-fou publication/activation doit rester effectif pour les vrais utilisateurs de web_fetch).
>
> **⛔ BLOQUANT : ne code AUCUNE implémentation avant la revue @02-sécurité de ta proposition.** Workflow attendu : (1) rédige la proposition écrite (fichier `PROPOSITION-SCOPING-H6C.md` sur la branche + commentaire PR) : périmètre exact, faux positifs évités, preuves que le 422 reste effectif pour les vrais cas web_fetch, tests prévus ; (2) soumets-la à @02 (commentaire PR « revue @02 demandée ») ; (3) attends la VALIDATION @02 ; (4) seulement alors implémente.
>
> **Rôles :** @02-sécurité (owner, revue bloquante), @03-backend, @09 arbitre externe.
>
> **Contraintes :** PR ready-for-review au 1er push (la PR peut d'abord contenir UNIQUEMENT la proposition + tests de cadrage, puis l'implémentation après validation @02 en commits suivants) ; CI 37/1/0 au head ; verdict @09 ; merge sur « Go pour N » ; zéro-secret ; contrats additifs sans défaut zod ; locks non touchés ; le garde-fou de publication existant ne doit JAMAIS être affaibli (non-régression 422 prouvée par tests).
>
> **Docs : ta ligne uniquement** (ligne 2b du script, §10, TODO, README).

## 2. Livrables

1. Proposition scoping (revue @02) + `backlog/recommandations-sec-h6c-2026-12-31.md`
2. `insight/insight-<n>-sec-h6c.md` + ligne §10
3. TODO/script/README ligne H6(c)
4. PR ready-for-review `vibe/sec-h6c-2026-12-31`

## 3. Côté @09 à la livraison

Vérif que la revue @02 VALIDATION est bien déposée AVANT les commits d'implémentation → revue @09 → verdict → « Go pour N » → merge.

## 4. Nettoyage après merge

```bash
cd C:\AITest\A-IR-DD2\PersistAIRDD2
git worktree remove ..\worktree-sec-h6c --force
git branch -D vibe/sec-h6c-2026-12-31
```
