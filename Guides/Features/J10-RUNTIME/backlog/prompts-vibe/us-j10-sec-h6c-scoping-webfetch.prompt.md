# Prompt Vibe — LOT H6(c) : scoping du garde-fou web_fetch aux agents qui l'utilisent réellement

> **PRÊT — à lancer depuis la main courante** (au 2026-12-31 : `84e799c`, post-#209). Branche : `vibe/sec-h6c-2026-12-31`, worktree séparé (voir `sessions/launch-h6c-scoping-webfetch.launch.md`).
> **⛔ RÈGLE BLOQUANTE : aucune implémentation avant la revue @02-sécurité (owner) de ta proposition.** @09 arbitre en dernier recours. Une PR par lot, ready-for-review au 1er push.
> **Rôles :** @02-sécurité (owner, revue bloquante), @03-backend, @10-securite-audit (revue), @09 (verdict/merge).

## 0. Contexte

Chantier point 5 sécurité (L1–L4/H6). Déjà mergés : L1 #205, H6(a,b) #207, L3 #208, L2 #209 (main `84e799c`, CI verte).
H6(a,b) livrés : 'Web Fetch Tool' n'est plus attribuée **par défaut** (fallback prototype) sans `webSearchParams`, et le 422 `WEB_FETCH_GUARDRAILS_MISSING` est rendu actionnable en UI (`J10WebFetchGuardrailsError` → `WebSearchParamsModal` — PR #207, insight-56).

**H6(c) = scoping du garde-fou** : aujourd'hui `validateWebFetchGuardrails` s'applique à toute instance portant la capability 'Web Fetch Tool' (déclarée), même si le graphe V2 ne l'utilise pas réellement. Le lot vise à scopper ce contrôle aux agents/instances qui utilisent **réellement** l'outil `web_fetch` dans le graphe du workflow — **sans jamais affaiblir le garde-fou** pour les vrais utilisateurs.

Référentiels : `us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` (§0 lot H6 point c), `launch-point5-securite-l1-l4-h6.md` (ligne 2b + arbitrages), `insight-56-sec-h6.md`, `recommandations-sec-h6-2026-12-31.md`.

Fichiers repérés : `backend/src/validators/workflow-validator.ts` (`validateWebFetchGuardrails`, `WEB_FETCH_TOOL_CAPABILITY`, `WebFetchGuardrailInstance`), `backend/src/routes/j10WorkflowDeployments.routes.ts` (`assertWebFetchGuardrails`), `backend/src/routes/agent-instances.routes.ts` (H6(a)), tests : `backend/src/__tests__/workflow-validator.test.ts`, `backend/src/__tests__/agent-instance-webfetch-default.test.ts`.

## 1. Phase 1 — PROPOSITION (obligatoire, avant tout code)

Rédige `PROPOSITION-SCOPING-H6C.md` sur la branche et poste-la en commentaire de la PR avec « revue @02 demandée ». La proposition doit contenir :

1. **Périmètre exact** : définition précise de « utilise réellement web_fetch dans le graphe V2 » (capabilities déclarées de l'instance ? toolSelection du prototype ? nœud V2 effectivement câblé ?) — avec les cas limites (instance avec capability mais jamais appelée, edge supprimée, prototype modifié après publication…).
2. **Faux positifs évités** : liste des scénarios où l'ancien comportement bloquait à tort, et pourquoi la proposition les corrige.
3. **Preuve de non-affaiblissement** : scénarios où le 422 `WEB_FETCH_GUARDRAILS_MISSING` doit **toujours** partir (vrai utilisateur de web_fetch sans `allowed_domains`/`max_uses`) — avec les tests qui le prouvent.
4. **Plan de tests** : unitaires (validateur), routes (deployments activate/releases), non-régression des suites existantes citées ci-dessus, E2E impactés.
5. **Risques** : hash de contrat, release immutable,activité post-publication (un graphe édité après publication change-t-il le scoping ?), perf (lecture graphe V2 au moment du 422).

**Attends la VALIDATION @02 en commentaire PR avant de passer à la phase 2.** Tout écart = amendement du contrat + test dans la même PR.

## 2. Phase 2 — Implémentation (après VALIDATION @02)

- Implémente la proposition validée, une seule PR `vibe/sec-h6c-2026-12-31`, ready-for-review dès le 1er push (la PR peut contenir d'abord la proposition seule, puis les commits d'implémentation après validation @02).
- CI verte au head (`gh pr checks` = 37 pass / 1 skipping / 0 fail) avant merge.

## 3. Contraintes non négociables

- **Garde-fou jamais affaibli** : le 422 publication/activation reste effectif pour tout vrai utilisateur de web_fetch sans garde-fous (preuve par tests, non-régression des suites existantes).
- Zéro-secret absolu (`AGENTS.md` §4) ; contrats additifs, champs optionnels **sans défaut zod** (hash stable) ; `returnDocument:'after'` jamais `'new:'` ; locks non touchés (ou regen **npm 10 uniquement** + dual gate ×4).
- Revue @02 de conformité déposée en commentaire PR + verdict @09 ; merge UNIQUEMENT sur autorisation explicite @09 (« Go pour N »). Jamais de push direct sur main.
- DoD §8 : QA manuelle avec codes HTTP attendus documentés ; erreurs console navigateur bloquantes.
- Docs : tu ne modifies QUE ta ligne (ligne 2b du script de lancement, §10, TODO, README) — @09 fusionne les conflits au rebase.

## 4. Livrables

1. `PROPOSITION-SCOPING-H6C.md` (revue @02) + `backlog/recommandations-sec-h6c-2026-12-31.md`.
2. `insight/insight-<n>-sec-h6c.md` (≥1 règle §10) + ligne §10 du backlog.
3. Handoff lot suivant + ligne `prompts-vibe/README.md`.
4. TODO `J10-RUNTIME-reste-a-faire.md` + ligne 2b du script de lancement : cocher H6(c) avec n° de PR.
5. PR ouverte ready-for-review avec preuves (tests, tsc, eslint, prettier, CI head).
