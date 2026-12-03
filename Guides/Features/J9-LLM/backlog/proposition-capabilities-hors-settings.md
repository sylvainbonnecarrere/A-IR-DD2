# Proposition révisée — Capabilities hors des paramètres LLM, au niveau prototype ET agent

**Statut : PROPOSITION RÉVISÉE v2 — en attente de validation du responsable** (2026-12-03, après
retour : la v1 ne proposait qu'une option et plaçait tout au niveau agent — insuffisant).
Aucun code modifié ici.

## 1. Constat (campagne QA + code)

- Les capabilities dépendent du **modèle** (voire du provider), pas du compte : les stocker par
  provider dans les paramètres LLM (`LLMConfig.capabilities`, édité dans l'onglet LLM du
  `SettingsModal`) crée une double source de vérité et des valeurs fausses au changement de
  modèle. La liste affichée vient du catalogue statique daté `llmModels.ts` (ex. Anthropic
  incomplet) alors que le catalogue hybride `ModelDescriptor.capabilities` (`GET /api/llm/models`)
  est à jour.
- Trois niveaux coexistent aujourd'hui : provider (`LLMConfig.capabilities`), prototype
  (`AgentPrototype.capabilities`), instance (`AgentInstance.capabilities`).

## 2. Spec / demandes utilisateurs à respecter

1. **Prototype-level** : un prototype peut être transformé en **template réutilisable sur
   plusieurs workflows** → le prototype porte un jeu de capabilities par défaut.
2. **Agent-level** : plusieurs agents d'un même workflow partagent la majeure partie de la
   configuration via le **même prototype**, puis ajustent les légères différences au niveau de
   la configuration de l'agent → l'instance peut surcharger les capabilities du prototype.

→ Les capabilities vivent donc à **deux niveaux** : prototype (défaut, héritable, templatable)
et agent (surcharge). **Plus au niveau provider.**

## 3. Options proposées

| Option | Principe | Avis |
|---|---|---|
| **A — status quo (3 niveaux)** | provider + prototype + agent | ❌ rejeté : double source de vérité, valeurs fausses (constat QA) |
| **B — prototype + agent, source = descripteur modèle ∩ provider (RECOMMANDÉE)** | `AgentPrototype.capabilities` = défaut du prototype/template ; `AgentInstance.capabilities` = surcharge agent ; calculées depuis le **descripteur du modèle résolu** (catalogue) ∩ capabilities provider (statut vault). Settings LLM = provider + activé + clé/endpoint uniquement | ✅ respecte les 2 cas d'usage, une source de vérité par niveau, valeurs justes |
| **C — calcul runtime uniquement, rien de stocké** | capabilities déduites à l'exécution du modèle | ❌ rejeté : l'utilisateur veut les régler explicitement (spec), et les garde-fous web_fetch ont besoin du signal persisté sur l'instance |
| **D — prototype seul, agent en lecture seule** | l'agent hérite sans pouvoir modifier | ❌ rejeté : contredit le 2e cas d'usage (ajustements fins par agent) |

## 4. Cible (option B)

- **Paramètres LLM (SettingsModal)** : plus d'éditeur de capabilities. On garde provider +
  toggle activé + clé/endpoint (write-only). Backend : le champ `LLMConfig.capabilities` reste
  accepté en lecture/écriture (rétrocompatible) mais **ignoré à l'exécution** ; le front cesse
  de l'envoyer.
- **Prototype (AgentFormModal)** : sélecteur de capabilities piloté par
  `useResolvedLLMConfig(provider, model).descriptor.capabilities` ∩ capabilities provider
  (statut vault). Défaut = toutes les capabilities supportées ; persisté sur
  `AgentPrototype.capabilities` et donc dans les **templates** dérivés.
- **Agent (AgentConfigurationModal)** : hérite du prototype (`instance.capabilities` vide →
  prototype), peut surcharger ; la surcharge est tracée dans `customizedFields` (US-J9-09 :
  `capabilities` en fait partie). Règle : sélection explicite gagne ; au changement de modèle,
  si non customizée, les capabilities sont re-dérivées du nouveau descripteur.
- **Runtime** : effective = `instance.capabilities` (si custom) ?? `prototype.capabilities` ??
  descripteur(model).capabilities ∩ provider. `mergeCapabilities` (merge provider au boot)
  retiré du chemin d'exécution. Garde-fous `validateWebFetchGuardrails` (US-J9-05) lisent déjà
  `AgentInstance.capabilities` → inchangés.
- Repli si catalogue indisponible : descripteur `inferred` (profil conservateur), jamais de
  déduction depuis le nom du modèle.

## 5. Plan en US (après merge de J9-09/10)

- **US-J9-11** — Settings LLM sans capabilities (UI + front n'envoie plus le champ ; backend
  l'ignore à l'exécution, champ conservé pour rétrocompat) ; tests SettingsModal/llmConfigService.
- **US-J9-12** — Capabilities prototype-level : `AgentFormModal` piloté par le descripteur
  catalogue ∩ provider, persisté sur `AgentPrototype.capabilities`, propagé aux templates.
- **US-J9-13** — Capabilities agent-level : `AgentConfigurationModal` hérite du prototype,
  surcharge tracée dans `customizedFields` ; runtime : résolution
  instance ?? prototype ?? descripteur, `mergeCapabilities` retiré du boot ; tests resolver/garde-fous.
- **US-J9-14** — Migration/backfill : au premier édition d'un ancien agent, si
  `capabilities` vide → dérivées du descripteur de son modèle (jamais de l'ancien champ
  provider) ; note de migration dans le backlog.

## 6. Points de vigilance

1. Rétrocompatibilité : anciens agents → on lit d'abord `instance.capabilities`, puis
   `prototype.capabilities` ; l'ancien champ provider n'est plus jamais lu à l'exécution.
2. Garde-fous web_fetch (US-J9-05) : déjà au niveau instance → aucun changement, plus fiable.
3. Templates (`customAgentTemplates`) : transportent les capabilities du prototype.
4. Guest mode : mêmes flux en sessionStorage.
5. Contrat gelé `backend/src/domain/llm/` : non touché.
6. i18n + texte explicatif « les capabilities dépendent du modèle choisi » dans les modales.
7. Tests : SettingsModal, AgentFormModal, AgentConfigurationModal, runtimeConfigResolver,
   runtimeConfigRepository, garde-fous.
8. Coordination US-J9-09 (`customizedFields` inclut `capabilities`) et US-J9-10 (modales agent
   sur le catalogue — le descripteur utilisé par J9-12/J9-13 vient de là).
9. Recette manuelle obligatoire (DoD §8, leçon QA 2026-12-03) : créer un prototype, le
   transformer en template, créer 2 agents depuis ce prototype sur un workflow, surcharger
   une capability sur un seul agent (vérifier `customizedFields`), changer de modèle
   (re-dérivation), activer un workflow web_fetch sans garde-fous → 422 attendu.
10. Ne rien casser dans J9-09/10 en cours (PR #70 gelée jusqu'à QA verte).

## 7. Critères d'acceptation

- Onglet paramètres LLM sans éditeur de capabilities ; sauvegarde OK sans le champ.
- Prototype : capabilities = f(descripteur modèle ∩ provider), persistées, templatables.
- Agent : hérite du prototype, peut surcharger (tracé dans `customizedFields`).
- Runtime : résolution instance ?? prototype ?? descripteur ; plus aucune lecture du champ
  provider à l'exécution ; garde-fous web_fetch toujours bloquants.
- CI verte + recette manuelle rejouée (compte neuf / existant / guest).
