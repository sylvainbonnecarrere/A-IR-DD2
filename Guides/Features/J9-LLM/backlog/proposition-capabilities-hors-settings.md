# Proposition — Sortir les `capabilities` des paramètres LLM et les déléguer aux écrans prototype/agent

**Statut : PROPOSITION — en attente de validation du responsable** (2026-12-03, suite campagne QA).
Aucune code modifié ici ; plan à valider puis à découper en US.

## 1. Constat (QA + code)

- La campagne QA constate que les capabilities listées par modèle sont incomplètes
  (ex. Anthropic) : elles viennent du catalogue **statique et daté** `llmModels.ts`
  (`getModelCapabilities(provider, modelId)`), alors que le vrai catalogue hybride
  (`ModelDescriptor.capabilities`, US-J9-01/02, servi par `GET /api/llm/models`) est à jour.
- Logiquement, une capability dépend du **modèle** (voire du provider), pas du compte :
  les stocker par provider dans les paramètres LLM (`LLMConfig.capabilities`, éditées dans
  l'onglet LLM du `SettingsModal`, persistées via `POST /api/llm-configs`) crée une double
  source de vérité (provider vs agent) et des valeurs fausses quand on change de modèle.
- Trois niveaux existent aujourd'hui : provider (`LLMConfig.capabilities`), prototype
  (`AgentPrototype.capabilities`), instance (`AgentInstance.capabilities`, hérite du prototype).

## 2. Cible proposée

**Les capabilities deviennent une propriété de l'agent (prototype/instance)**, calculées et
éditées au niveau de l'écran de création/modification, depuis le **descripteur du modèle
résolu** (catalogue) ∩ les capabilities du provider (adapter, via le statut credentials) :

- **Paramètres LLM (SettingsModal)** : on garde provider + toggle activé + clé/endpoint
  (write-only). **L'éditeur de capabilities y est supprimé.** Le backend continue d'accepter
  le champ `capabilities` sur `/api/llm-configs` (rétrocompatible, champ ignoré à l'exécution) ;
  le front cesse de l'envoyer.
- **AgentFormModal (prototype) / AgentConfigurationModal (instance)** : le sélecteur de
  capabilities est piloté par `useResolvedLLMConfig(provider, model)` → `descriptor.capabilities`
  (mapping `ModelCapabilities` → `LLMCapability`, helper à écrire à côté de
  `SERVER_CAPABILITY_TO_LLM_CAPABILITY`) ∩ capabilities provider du statut vault.
  Défaut = toutes les capabilities supportées cochées ; l'utilisateur peut réduire.
  Persisté sur `AgentPrototype.capabilities` / `AgentInstance.capabilities` — là où le runtime
  et les garde-fous (`validateWebFetchGuardrails`, US-J9-05) lisent déjà.
- `getModelCapabilities` (statique) ne sert plus que de **repli** si le catalogue est
  indisponible (descripteur `inferred` = profil conservateur).

## 3. Options

| Option | Description | Avantages | Inconvénients |
|---|---|---|---|
| **A (recommandée)** | Capabilities 100 % agent-level, source = descripteur modèle ∩ provider, settings sans capabilities | Une seule source de vérité, valeurs justes (catalogue à jour), cohérent avec les garde-fous web_fetch déjà au niveau instance | Migration des anciens agents (voir vigilance), plus de code à toucher |
| B (light) | On garde le champ provider mais on le masque dans les settings ; édition uniquement côté agent | Plus rapide | Double source conservée, confusion maintenue |

## 4. Plan proposé (US)

- **US-J9-11 — Settings LLM sans capabilities** : retirer l'éditeur de l'onglet LLM du
  `SettingsModal` ; `handleSave` cesse d'envoyer `capabilities` (le backend le garde en
  lecture/écriture pour rétrocompat) ; i18n ; tests (SettingsModal, llmConfigService).
- **US-J9-12 — Capabilities pilotées par le descripteur dans les modales agent** :
  `AgentFormModal`/`AgentConfigurationModal` : sélecteur depuis
  `useResolvedLLMConfig(...).descriptor` ∩ statut provider ; persistance prototype/instance ;
  règle « sélection explicite gagne, sinon re-dérivée au changement de modèle » (cohérent avec
  `customizedFields` de US-J9-09 : `capabilities` en fait partie) ; tests.
- **US-J9-13 — Runtime** : retirer `mergeCapabilities` (merge provider→runtime au boot) ;
  la résolution par agent (`runtimeConfigResolver`) utilise `agent.capabilities ??
  descriptor.capabilities` ; garde-fous inchangés ; tests.

Dépendances : à faire **après** US-J9-09 (detach-on-edit, `customizedFields`) et en
coordination avec US-J9-10 (migration des écrans sur le catalogue) — les modales agent
passent de `llmModels.ts` au catalogue dans J9-10, et J9-12 branche le sélecteur de
capabilities sur ce même descripteur.

## 5. Points de vigilance

1. **Rétrocompatibilité anciens workflows** : les agents existants ont leurs capabilities sur
   l'instance/prototype → on continue de lire `agent.capabilities` en priorité. Les anciennes
   valeurs **provider** (`LLMConfig.capabilities`) deviennent ignorées à l'exécution. Backfill
   au premier édition : si `agent.capabilities` vide → dérivées du descripteur de son modèle
   (jamais de l'ancien champ provider). À documenter dans le backlog + note de migration.
2. **Garde-fous web_fetch (US-J9-05)** : `validateWebFetchGuardrails` lit déjà
   `AgentInstance.capabilities` (`Web Fetch Tool`) — inchangé, et même plus fiable puisque les
   capabilities seront réellement dérivées du modèle.
3. **Guest mode** : capabilities agent en sessionStorage, même flux — aucun changement.
4. **Contrat gelé `backend/src/domain/llm/`** : non touché (le changement porte sur
   `/api/llm-configs` et le front, pas sur le contrat LLM).
5. **Catalogue indisponible / descripteur `inferred`** : repli conservateur (profil
   `buildInferredDescriptor`), pas de déduction depuis le nom du modèle.
6. **Provider sans clé / statut indisponible** : capabilities provider inconnues → on se
   contente du descripteur (les outils natifs web restent réservés aux providers qui les
   déclarent, ex. Anthropic).
7. **i18n** : libellés des capabilities déplacés/réutilisés ; texte explicatif « les
   capabilities dépendent du modèle choisi » dans les modales agent.
8. **Tests à mettre à jour** : SettingsModal (retrait éditeur), AgentFormModal /
   AgentConfigurationModal (descripteur), `runtimeConfigRepository.mergeCapabilities`,
   `runtimeConfigResolver`, `llmConfigService`.
9. **Recette manuelle (DoD §8, leçon QA 2026-12-03)** : scénarios compte neuf / existant /
   guest — créer un prototype, changer de modèle (capabilities re-dérivées), décocher une
   capability (persistée sur l'agent, `customizedFields`), activer un workflow avec Web Fetch
   sans garde-fous → 422 attendu.
10. **Ne pas casser US-J9-09/10 en cours** : PR #70 gelée ; ce plan se fait après merge de
    09/10 rebased sur main à jour.

## 6. Critères d'acceptation (proposition)

- Onglet paramètres LLM : plus aucun éditeur de capabilities ; save fonctionne sans envoyer
  `capabilities` ; les anciennes configs restent lisibles.
- Modales prototype/agent : capabilities = f(descripteur modèle résolu ∩ provider), persistées
  sur l'agent ; changement de modèle re-dérive les défauts sauf sélection explicite.
- Runtime : aucune lecture de `LLMConfig.capabilities` à l'exécution ; garde-fous web_fetch
  toujours bloquants au niveau instance.
- CI verte + recette manuelle rejouée sur les 3 profils de compte.
