# Recommandations — LOT H6(a,b) sécurité : web_fetch nouvelle installation + 422 actionnable UI — 2026-12-31

**Branche :** `vibe/sec-h6-guardrails` · **PR :** #207 · **Chantier :** point 5 @09 L1-L4/H6 (handoff `us-j10-sec-suite-l1-h6.prompt.md`).

## 1. Ce qui a été livré

### H6(a) — pas d'attribution par défaut de 'Web Fetch Tool' sans garde-fous

- **Cause racine** : à la création d'instance (`POST /from-prototype`), les capabilities héritent du **prototype par fallback** — un prototype portant 'Web Fetch Tool' sans `webSearchParams` configurés produisait une instance dans l'état bloquant 422 `WEB_FETCH_GUARDRAILS_MISSING` à la publication.
- **Correctif** : helpers pure `isWebFetchGuardrailsConfigured` / `excludeWebFetchToolWithoutGuardrails` dans `backend/src/validators/workflow-validator.ts` (règle US-J9-05 factorisée — `validateWebFetchGuardrails` réutilise le même calcul) ; la route `agent-instances.routes.ts` retire 'Web Fetch Tool' **uniquement sur le fallback prototype** si les garde-fous ne sont pas configurés.
- **Choix explicite du frontend respecté** : capabilities envoyées dans `configuration_json` ne sont pas modifiées — le 422 de publication sera actionnable (H6(b)). **Garde-fou de publication non affaibli** (validation inchangée).

### H6(b) — 422 `WEB_FETCH_GUARDRAILS_MISSING` actionnable dans l'UI

- **Backend** : les issues portent `instanceName` dans `details` (validateur + `select` routes deployments/releases) — le 422 nomme l'agent concerné.
- **Front** : `j10RuntimeService` forward les `issues` (type `J10WebFetchGuardrailIssue`) ; nouveau composant `J10WebFetchGuardrailsError` (pattern `J10GraphIssuesError`) — résumé localisé + agents nommés + champs manquants + bouton « Configurer les garde-fous web » ouvrant `WebSearchParamsModal` (persistance `persistInstanceWebSearchParams`, pattern V2AgentNode). Wire dans `J10PublishReleaseControls` (Publier) et `J10DeploymentControls` (activation). i18n fr/en/es/de.

## 2. Tests & gates

- Backend **20/20** (helpers 6 cas + `instanceName` + route from-prototype 3 cas) ; non-régression **80/80 + 25/25**.
- Front **5/5** (composant) + **24/24** (suite workflow). tsc backend + front (2 configs) clean, eslint 0 warning, prettier clean, locks non touchés, `index.html` non modifié.

## 3. Suites proposées

1. **H6(c) — HORS SCOPE de ce lot** : scoping du garde-fou aux agents utilisant **réellement** web_fetch dans le graphe (instances hors graphe, instances orphelines). **Revue @02-sécurité OBLIGATOIRE avant (c)** — lot dédié après merge de (a)+(b). Ne pas traiter dans cette PR.
2. **Front descriptor auto-dérivation** : `llmCapabilitiesFromDescriptor` (front) auto-coche WebFetchTool si le modèle expose `webFetch` — attribution visible dans le formulaire agent (case à cocher), couverte par H6(b) si l'utilisateur laisse la capability sans garde-fous. Affinement possible en lot dédié (non bloquant).
3. **Tests** : le afterEach global de `src/__tests__/setup.ts` vide toutes les collections SAUF `users` entre les tests — toute suite qui a besoin d'un workflow/proto entre tests doit les recréer dans `beforeEach` (piège rencontré sur `agent-instance-webfetch-default.test.ts`, documenté dans le fichier).
