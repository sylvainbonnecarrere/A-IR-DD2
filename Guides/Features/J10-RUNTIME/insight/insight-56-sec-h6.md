# Insight-56 — LOT H6(a,b) sécurité : Web Fetch Tool non attribuée par défaut sans webSearchParams + 422 actionnable UI

**Contexte :** chantier point 5 @09 (L1-L4/H6), lot H6(a,b) — une PR (#207).
Branche `vibe/sec-h6-guardrails`. Voir `backlog/recommandations-sec-h6-2026-12-31.md`.
H6(c) (scoping du garde-fou) = **hors scope**, revue @02 obligatoire avant.

## §10 — Règles notées (réutilisables)

### 1. Ne pas attribuer par défaut une capability bloquante sans sa configuration

- **Pattern** : à la création d'un objet par **fallback** (héritage prototype), ne pas
  hériter d'une capability dont l'usage sans configuration fait échouer un garde-fou
  en aval. Helper pure dans le domaine (`workflow-validator.ts`) + application au
  point d'attribution (`agent-instances.routes.ts`), **uniquement sur le fallback** —
  un choix explicite du caller reste respecté.
- **Garde-fou non affaibli** : la validation en aval (`validateWebFetchGuardrails`,
  422 publication/activation) est **inchangée** — on supprime la footgun à la
  source, pas le contrôle.
- **Factoriser la règle** : un helper `webFetchGuardrailMissing()` privé partagé
  entre le validateur et les helpers publics évite la duplication de la règle
  US-J9-05 (allowed_domains non vide ET max_uses >= 1).

### 2. Rendre un 422 métier actionnable dans l'UI (pattern J10GraphIssuesError)

- **Backend** : enrichir les `issues[].details` du 422 avec ce que l'UI a besoin
  pour agir (**instanceName** en plus de instanceId + missing) — et `select` le
  champ en base (`name`).
- **Client** : forwarder les `issues` dans le type de failure (`J10Result`) — parsing
  du body d'erreur + propagation à TOUS les points de re-throw (3 sites dans
  `j10RuntimeService.ts`, sinon les issues sont droppées silencieusement).
- **Composant dédié** (pattern `J10GraphIssuesError`) : résumé localisé + liste
  nommée + **action** (bouton qui ouvre la modale de configuration de l'instance,
  persistance via le service existant — pattern V2AgentNode `handleSaveWebSearchParams` :
  `persistInstanceWebSearchParams` + `updateInstanceConfig` du store).
- **Dégradation gracieuse** : si l'instance n'est pas résolvable dans le store design
  (vue Supervision), afficher l'explication sans le bouton d'action.
- **i18n** : ajouter les clés dans les 4 locales (fr/en/es/de) ; signature `t()` du
  hook : `t(key, fallbackString, params)` — le fallback string n'est PAS interpolé,
  les params ne servent que si la clé existe dans la locale.
- **Piège i18n** : un template `'Agent {agent}'` double le préfixe si le nom
  d'agent le contient déjà — préférer `{agent} — …` avec le nom brut.

### 3. Leçons tests

- **afterEach global de `src/__tests__/setup.ts`** : vide toutes les collections
  SAUF `users` entre les tests. Toute fixture créée en `beforeAll` (workflow,
  prototype) est **effacée avant le 2e test** → recréer dans `beforeEach`
  (symptôme : 404 « Workflow introuvable » au 2e test d'une suite, alors que le
  test passe en isolation).
- **Route tests** : asserter sur le document Mongo persisté (`AgentInstance.findById`)
  plutôt que sur la forme de réponse transformée pour le front.
