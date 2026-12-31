# Prompt Vibe — Handoff chantier sécurité : lot suivant L3 (CSP bloquante)

> **PRÊT — à lancer après merge de la PR lot H6(a,b)** (PR #207, insight-56).
> **Agents :** @02-sécurité (**owner**), @03-backend, @09 (verdict/merge).
> Une branche = une PR = une session, ordre fixe du chantier : L1 ✅ → H6(a,b) ✅ → **L3** → L2 → L4.

## 0. État de départ

- **Lot H6(a,b) livré** : 'Web Fetch Tool' non attribuée par défaut sans `webSearchParams` (fallback prototype, `agent-instances.routes.ts` + helpers pure `workflow-validator.ts`) ; 422 `WEB_FETCH_GUARDRAILS_MISSING` actionnable dans l'UI (issues `instanceName`, forward `j10RuntimeService`, composant `J10WebFetchGuardrailsError` + `WebSearchParamsModal`, wire Publier + activation, i18n fr/en/es/de). Garde-fou de publication non affaibli. H6(c) = **hors scope, revue @02 obligatoire avant**, lot dédié.
- Voir `insight-56-sec-h6.md` et `recommandations-sec-h6-2026-12-31.md`.

## 1. Mission — LOT L3 UNIQUEMENT : CSP bloquante (jamais `'unsafe-eval'`)

Référentiels : prompt maître `backlog/prompts-vibe/us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` (§0 tableau L3) + script `launch-point5-securite-l1-l4-h6.md`.

1. `git fetch origin && git checkout main && git pull --ff-only`, vérifier que la PR H6(a,b) (#207) est **mergée** et la CI main verte ;
2. créer la branche `vibe/sec-l3-<suffix>` depuis main à jour ;
3. **L3** : durcir la CSP — **jamais `'unsafe-eval'`** ; analyser les sources inline/eval du bundle (Monaco, etc.) et proposer le durcissement minimal sans casser le front (tests front + semi-e2e) ;
4. Contraintes : `index.html` **jamais modifié** (hashes CSP inline) ; PR ready-for-review dès le 1er push ; CI verte au head ; revue @02 (owner) + verdict @09 ; merge sur autorisation explicite @09 ; zero-secret absolu ; contrats additifs sans défaut zod.

## 2. Livrables attendus (par lot)

1. `backlog/recommandations-sec-l3-<date>.md` ;
2. insight §10 `insight-<n>-sec-l3.md` + ligne §10 du backlog ;
3. prompt de handoff lot suivant (**L2 — JWT localStorage→cookie HttpOnly**, migration douce avec re-login, fallback guest) + ligne `prompts-vibe/README.md` ;
4. TODO `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` : cocher L3 avec n° de PR.
