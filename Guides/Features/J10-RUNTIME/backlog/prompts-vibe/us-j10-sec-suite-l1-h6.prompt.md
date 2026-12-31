# Prompt Vibe — Handoff chantier sécurité : lot suivant H6(a,b)

> **PRÊT — à lancer après merge de la PR lot L1** (3a + 3b, insight-55).
> **Agents :** @02-sécurité (**owner**), @03-backend, @06-frontend, @10-securite-audit,
> @09 (verdict/merge). Une branche = une PR = une session, ordre fixe du chantier.

## 0. État de départ

- **Lot L1 livré** : `POST /api/llm-configs` refuse `apiKey` (422
  `API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT`, chemin canonique =
  `POST /api/llm/credentials`) ; routes `/api/local-llm/*` + `/api/lmstudio/*`
  en **requireAuth** ; `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` obligatoire en mode
  `dedicated` (fail-closed bootstrap exit 1, documenté `.env.example`, gate
  env.example étendue). Voir `insight-55-sec-l1.md` et
  `recommandations-sec-l1-2026-12-31.md`.
- **Point de vigilance hérité** : impact guest possible sur les proxies locaux
  (401 sans token) — QA manuelle DoD §8 à faire avec @09/@02 avant de clore L1.

## 1. Mission — LOT H6(a,b) UNIQUEMENT

Référentiels : prompt maître
`backlog/prompts-vibe/us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` (§0 tableau
H6) + script `launch-point5-securite-l1-l4-h6.md`.

1. `git fetch origin && git checkout main && git pull --ff-only`, vérifier que
   la PR L1 est **mergée** et la CI main verte ;
2. créer la branche `vibe/sec-h6-<suffix>` depuis main à jour ;
3. **H6(a)** : ne pas attribuer par défaut la capability 'Web Fetch Tool' sans
   `webSearchParams` (`backend/src/validators/workflow-validator.ts`,
   `validateWebFetchGuardrails`) ;
4. **H6(b)** : rendre le 422 `WEB_FETCH_GUARDRAILS_MISSING` **actionnable dans
   l'UI** (explication + lien vers les paramètres de recherche web de l'agent) —
   routes releases/deployments + UI publication ;
5. **H6(c) HORS SCOPE de ce lot** : scoping du garde-fou aux agents utilisant
   réellement web_fetch — **revue @02-sécurité OBLIGATOIRE avant (c)**, à traiter
   dans un lot dédié après (a)+(b).

Contraintes communes : PR ready-for-review dès le 1er push, CI verte au head,
revue @02 (owner) + verdict @09, merge sur autorisation explicite @09,
zero-secret absolu, contrats additifs sans défaut zod, `index.html` jamais
modifié (hashes CSP inline).

## 2. Livrables attendus (par lot)

1. `backlog/recommandations-sec-h6-<date>.md` ;
2. insight §10 `insight-<n>-sec-h6.md` + ligne §10 du backlog ;
3. prompt de handoff lot suivant (**L3 — CSP bloquante**, jamais `'unsafe-eval'`)
   + ligne `prompts-vibe/README.md` ;
4. TODO `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` : cocher H6 avec n° de PR.
