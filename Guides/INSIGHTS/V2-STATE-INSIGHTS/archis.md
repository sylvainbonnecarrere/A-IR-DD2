## Revue d'architectes externes au 02/12/2026- Avis et critiques

1. Architecte 1 
- A-IR-DD2 paraît plus ambitieux comme constructeur et runtime de workflows d’agents, il ne fait pas office d'outil de contrôle d’agents de codage. Il faut fixer un cap entre des projets tels n8n version Agents ai, CrewAI, Hermes ou Grok Bot.
- La proposition de valeur d'A-IR-DD2 n’est donc pas simplement « créer des agents avec des connecteurs et des déclencheurs » : ces usages sont déjà revendiqués par plusieurs produits. La différenciation à viser est plus précise : un même workflow visuel, testable et traçable, utilisable en conversation comme en automatisation, avec contrôle humain et visibilité sur l’exécution en direct. C’est une direction cohérente — à condition que le moteur la rende réellement fiable.
- Le périmètre est très large. Canvas, multi-LLM, mémoire, RAG, fonctions, bases de données, API, événements, stockage média, sandbox et gouvernance : c’est une surface produit et sécurité coûteuse à maintenir, surtout pour un projet solo. Le risque est d’avoir beaucoup de briques, mais aucune expérience d’usage nettement meilleure que les outils spécialisés.
- La sandbox mérite une revue approfondie. « Exécution dans Docker » ne suffit pas à établir l’isolation : il faut vérifier les capacités retirées, l’accès réseau, les montages, les limites CPU/mémoire, les identités des processus et les chemins d’évasion. La passerelle Docker dédiée est une bonne séparation de privilèges documentée, mais ne prouve pas à elle seule que les fonctions non fiables sont contenues.
- Le différenciateur doit être resserré. « Beaucoup de fournisseurs + un canvas » est facile à copier et difficile à défendre. La valeur durable viendra plutôt d’une propriété mesurable : exécutions reproductibles, contrôle des permissions, auditabilité, reprise fiable, connecteurs métier réellement utiles, ou déploiement sécurisé simplifié.
- Reprise après panne : la persistance aide, mais l’« exactly once » n’est pas garanti
Persister les échanges LLM et les résultats des outils par blocs est une bonne approche. Mais un appel LLM rejoué n’est ni sans coût, ni garanti de produire le même résultat. Enregistrez ce qui est nécessaire pour distinguer une reprise d’un nouveau tour : requête envoyée, configuration pertinente, réponse reçue si disponible et statut de l’appel.

- La clé (runId, toolCallId) est utile pour détecter des doublons à l’intérieur d’un run, mais elle ne garantit pas à elle seule qu’un effet externe ne se produira qu’une fois. Si le processus tombe après l’envoi d’un courriel mais avant l’enregistrement du succès, le système peut ignorer si l’action a abouti. Pour les outils à effet de bord, prévoyez un état « résultat incertain », une clé d’idempotence transmise au service externe lorsqu’il la supporte, ou une approbation/réconciliation humaine. Gardez la quarantaine pour les cas réellement ambigus, plutôt que de prétendre éliminer tout doublon.

- Une boucle commune aux providers : oui, avec un catalogue de capacités vérifiées
Unifier l’agent runner est sain, mais « tool calling natif ou repli émulé » ne devrait pas devenir un simple choix automatique invisible. La qualité et les limites du support d’outils varient selon le fournisseur, le modèle et parfois sa version.

- Pour votre objectif de mise à jour des providers, créez une source de vérité centrale pour les modèles et leurs capacités : appels d’outils, formats de sortie structurée, vision, contexte, contraintes particulières. Gardez la provenance et la date de vérification de ces informations, puis testez les adapters sur des cas reproductibles. Les pages et fenêtres de l’interface devraient dériver de ce catalogue plutôt que maintenir chacune leur propre inventaire.

- Le parser de tool calls en TypeScript pur est un bon choix de portabilité. Le repli émulé, lui, doit être visible dans le diagnostic et testé comme un mode distinct : il peut fonctionner, mais il ne doit pas être présenté comme équivalent au support natif.

Rapport : 
Ordre de livraison que je recommande
Définir les contrats : modes d’exécution, lieux d’exécution, capacité provider, interface des outils, états de run/tâche, permissions et budgets.
Rafraîchir les providers et modèles dans un catalogue central, avec tests de capacités et mise à jour des écrans depuis cette source.
Construire le runtime commun durable : run, séquence d’événements, reprise, logs, budgets et états d’outils incertains.
Mettre en place les snapshots publiés, puis le suivi live par abonnement/replay.
Livrer quelques outils sandboxés et les tester sur des cas de sécurité et de coût.
Ajouter les déclencheurs calendrier/webhook, avec leases et gestion des événements manqués.
Ajouter la délégation, puis les handoffs et MCP côté serveur après stabilisation des permissions et de l’observabilité.

2. Architecte 2
- Le catalogue de capabilities des LLMclouds dans llmModels.ts sont périmés. Un chantier de plusieurs travaux est nécessaire : récupération des nouveaux modeles et leurs fonctionnalités (capabilities), intégration dans les formulaires de configuration de prototypes et d'agents, intégration des boutons pour les utilisateurs sur la carte, récupération des détails et différences et adatation pour les formulaires utilisateurs.
Au niveau de l'architecture : les providers cloud n'utilisent pas la boucle. AdapterFactory ne renvoie un adapter que pour LM Studio. Pour OpenAI, Anthropic et Gemini, useAgentChat fait un seul tour d'outils, puis aplatit les résultats dans un faux message user et rappelle le modèle. Il n'y a pas de vrais blocs tool_result, pas de multi-étapes, pas de garde-fou, et la logique est dupliquée dans V2AgentNode (2 119 lignes). Les modèles les plus capables ont la boucle la plus faible.
- Ce qui manque pour des workflows indépendants de la session
Le proxy est sans état (un appel = un tour), la seule cible de run persistante est UserToolRun (outils), et TaskInstance n'existe que comme contrat Zod. La boucle d'agent multi-tours tourne toujours dans le navigateur (runAgentLoop, appelée par V2AgentNode et useAgentChat). Je n'ai pas relu la branche cloud de useAgentChat.
Deux points utiles du code existant :
Le proxy se prête à un appel interne. LLMOrchestrationProxy.stream(userId, req, signal) prend un userId explicite, donc un AgentRunner peut l'appeler en process avec le propriétaire du workflow, sans HTTP ni session. runId, workspaceId et agentInstanceId figurent déjà dans le schéma de requête.
Workflow.isActive désigne le workflow sélectionné : selectWorkflow le pose à true. Pour « Activer en sourdine », utilisez un champ distinct, par exemple activation: { status, releaseId }, sinon la confusion est garantie.
- Le modèle de message est trop pauvre. UnifiedChatMessage.content est une chaîne : impossible de faire un aller-retour fidèle de blocs thinking (avec signature), de blocs serveur ou de contenus multimodaux.
- Autres restes : express.json({ limit: '50mb' }) est toujours global, et la CSP est encore en Report-Only.
- taskRuntimeInfra.service.ts contient un TaskLeaseService basé sur des Map en mémoire. Cela viole votre invariant n°1 et ne sert à rien aujourd'hui. Ne bâtissez pas Tim dessus, mais sur MongoRunLeaseService.
- Point de verification qui me deplait : La boucle agentique tourne dans le navigateur. runAgentLoop est appelée depuis V2AgentNode et useAgentChat. D'après mes recherches, le backend n'appelle aucun LLM (hors proxy LM Studio) : son worker durable n'exécute que des outils utilisateur.
Conséquences : fermer la fenêtre tue l'agent, et l'objectif « runs sans navigateur ouvert » de ton plan d'origine n'est pas atteint pour les agents.
Tim (cron, webhooks) est impossible sans runtime agent serveur.
Tu as investi dans la durabilité de la feuille (l'outil), pas du tronc (la boucle LLM). C'est le point d'architecture le plus important avant d'ajouter des features.

Architecture proposée

1. Un seul moteur, côté serveur, pour « live » et « suivi ». Le live devient un run interactif lié à l'instance du node, le suivi un abonnement aux événements d'un run. Le navigateur n'est plus qu'un client, sur useRuntimeStore et useWorkflowRunSync déjà en place. On supprime ainsi la boucle dupliquée dans le front. Les événements sont persistés avec un numéro de séquence, pour rejouer après reconnexion (afterSeq).

2. Activer = publier un snapshot immuable. POST /workflows/:id/activate valide le graphe puis crée un WorkflowRelease ; les runs exécutent ce snapshot, jamais le brouillon du canvas. La validation vérifie :

l'absence de cycle de délégation ;
que chaque provider est joignable par le serveur et que sa clé est dans le vault ;
les outils autorisés ;
la présence de budgets.

Un node LM Studio local rend le workflow non activable, car le serveur ne voit pas le localhost de l'utilisateur. Marquez ces nodes executionLocus: 'browser'.

3. Durabilité au grain du tour LLM. Après chaque tour et chaque tool_result, on persiste le transcript en blocs. À la reprise on relit le transcript :

un tour LLM interrompu peut être rejoué (coût, pas d'effet de bord) ;
un outil running perdu garde votre politique de quarantaine, sauf s'il est déclaré idempotent ;
la clé d'idempotence est (runId, toolCallId).

Sans cela, chaque redémarrage mettrait un run entier en quarantaine.

4. Une seule boucle pour tous les providers. Tool calling natif si la capability existe, sinon repli émulé. ToolCallParser et FunctionCallingPromptBuilder sont du TypeScript pur et portables côté backend.

5. Délégation en tâches enfants, pas en récursion mémoire.

Une arête de type delegation donne à l'agent source un outil généré delegate_to_<cible>. Le nom est validé contre une liste blanche, comme vos outils actuels.
L'appel crée un TaskInstance enfant (parentTaskId, depth, rootRunId). Le parent passe en blocked, état déjà prévu par votre state machine, puis repasse ready avec le résultat comme tool_result.
Garde-fous : profondeur et fan-out maximum, budget hérité et décrémenté, détection de cycle à l'activation, et l'enfant ne reçoit que task et inputs, pas le transcript du parent.
WorkflowEdge.type est aujourd'hui un style visuel (default|step|smoothstep|straight). Il faut un champ kind sémantique à part.
Je commencerais par appel-retour (borné, durable), le handoff (transfert de contrôle) viendrait après.

6. Déclencheurs sans Redis. Une collection schedules avec nextRunAt et un claim atomique findOneAndUpdate suffit, avec la clé d'idempotence scheduleId + fireTime. Cela reste cohérent avec votre invariant « Mongo seul ». Prévoyez une politique missedRuns: skip|runOnce au redémarrage, et pour les webhooks une signature HMAC plus une clé d'idempotence. Le type de node trigger existe déjà dans WorkflowNodeV2.

7. Garde-fous propres aux agents autonomes.

Budgets par release (tours, tokens, durée, appels d'outils, profondeur) et kill-switch. Le rate-limit actuel de 30 req/min est HTTP et par utilisateur, donc un runner en process le contourne.
Approbation humaine (blocked) pour les outils à effet de bord.
Pour web_fetch, la doc elle-même signale un risque d'exfiltration en présence d'entrées non fiables : utilisez allowed_domains et max_uses.

Ordre de livraison :

Gateway v2 (blocs de contenu, correctifs Anthropic, capabilities, catalogue) et modèles WorkflowRelease / WorkflowRun / TaskInstance en parallèle.
AgentRunner mono-agent branché sur le worker durable, avec budgets, et le suivi sur ce moteur.
Live via le serveur, et en parallèle activation et scheduler Tim.
Délégation.
Approbations, handoff, MCP côté serveur.

3. Architecte 3


-  Mes critiques ne concernent que le point du catalogue des capabilities du LLM Cloud 

• Couplage fort Catalogue ↔ UI (llmModels.ts ↔ Formulaires) :
Ajouter ou mettre à jour un modèle (gpt-5.x, gemini-3, claude-4.5, grok-4, glm-4) impose aujourd'hui de toucher à plusieurs fichiers dispersés (types, listes statiques, composants de formulaire, logique d'appel). Ce couplage freine chaque mise à jour de fournisseur.
• Incompatibilités sémantiques des paramètres modernes :
Les LLMs de nouvelle génération ont introduit des contraintes fortes : exclusion mutuelle entre temperature et les paramètres de raisonnement (reasoning_effort, thinking.budget_tokens), formats de sortie structurés (json_schema strict), et capacités multimodales variables. Sans validation pilotée par le modèle, les formulaires permettent des combinaisons qui provoquent des erreurs HTTP 400 à l'exécution.
• Duplication de la logique de rendu et de validation (et non de la donnée) :
Il est tout à fait légitime qu'une instance d'agent sur un workflow B ait un modèle ou une température différente de son prototype conçu dans Archi. En revanche, la logique qui affiche les champs disponibles, gère les dépendances entre paramètres et valide la cohérence de la configuration ne doit exister qu'à un seul endroit.
• Absence de gestion du cycle de vie des modèles (Découverte & Dépréciation) :
Les fournisseurs retirent ou renomment régulièrement leurs modèles. Sans catalogue dynamique hybride et mécanisme d'alias, les workflows existants et les prototypes sauvegardés deviennent obsolètes sans assistance de migration pour l'utilisateur.

2. Méthodologie de travail détaillée (Chantier J9-LLM)

Pour mener ce chantier proprement sans casser les workflows existants ni les prototypes déjà enregistrés en base MongoDB, voici la séquence d'exécution en 4 phases :

Phase 1 : Fondations & Contrat Pivot (Semaine 1 - Jours 1-2)

• Livrable : Le package/module de types partagés ModelDescriptor + LLMExecutionConfig + règles de compatibilité.
• Action : Modéliser toutes les capacités et contraintes des LLMs modernes dans un format déclaratif unique, consommable à la fois par le backend (normalisation) et le frontend (génération dynamique des formulaires).

Phase 2 : Catalogue Hybride Backend (ModelCatalogService) (Semaine 1 - Jours 3-5)

• Livrable : Endpoint GET /api/llm/models + moteur de fusion (Base de connaissances interne + API /models des providers) + table legacyAliases.
• Action : Permettre au backend de découvrir les nouveaux modèles disponibles sur les comptes des utilisateurs (ex: nouveaux snapshots OpenAI/Anthropic/Gemini) tout en les enrichissant avec nos métadonnées de capacités et de tarification (pour Bos).

Phase 3 : Moteur UI Polymorphe & Gestion d'État (Semaine 2)

• Livrable : Hook useResolvedLLMConfig + composant <LLMConfigForm /> (modes full et compact) branché dans Archi, AgentConfigurationModal et les panneaux contextuels du canvas.
• Action : Remplacer tous les formulaires spécifiques par ce moteur unique, en respectant l'autonomie des instances sur la carte tout en rendant explicite la relation avec le prototype d'origine.

Phase 4 : Migration Sémantique par Vagues (Semaine 3)

• Livrable : Mise à jour des adapters backend créés en J8-SEC, du plus complexe au plus simple :
	1. Vague 1 (Reasoning & Strict Tools) : Anthropic (thinking.budget_tokens, prompt caching, tools stricts) & OpenAI (gpt-5.x, reasoning_effort, json_schema).
	2. Vague 2 (Multimodal & Long Context) : Google Gemini (gemini-3, thinking_level, context caching) & xAI (grok-4).
	3. Vague 3 (OpenAI-Compatible & Spécialisés) : GLM (Zhipu), Mistral, DeepSeek, Groq, et endpoints locaux (Ollama/LMStudio).

3. Solutions architecturales pérennes et professionnelles


A. Le Contrat Pivot : ModelDescriptor (Schéma Déclaratif)

C'est la pierre angulaire de l'architecture. Le frontend ne contient aucun if (provider === 'anthropic'). Il lit uniquement le descripteur du modèle actif :
typescript
export type ParameterControlType = 'slider' | 'select' | 'number' | 'toggle' | 'json_schema';

export interface ParameterDefinition {
  key: keyof LLMParameters;
  labelKey: string; // Clé i18n (8 langues supportées dans A-IR-DD2)
  control: ParameterControlType;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string | number; labelKey: string }>;
  defaultValue: unknown;
  /** Liste des clés de paramètres incompatibles si celui-ci est actif */
  disables?: Array<keyof LLMParameters>;
  /** Condition d'affichage dynamique (ex: visible uniquement si reasoning === true) */
  visibleWhen?: (params: Partial<LLMParameters>) => boolean;
}

export interface ModelDescriptor {
  id: string;
  providerId: ProviderId;
  displayName: string;
  family: string; // ex: 'claude-4', 'gpt-5', 'gemini-3', 'glm-4'
  status: 'active' | 'preview' | 'deprecated';
  replacedBy?: string; // ID du modèle de remplacement recommandé
  limits: {
    contextWindow: number;
    maxOutputTokens: number;
  };
  capabilities: {
    streaming: boolean;
    toolCalling: boolean;
    strictStructuredOutputs: boolean;
    vision: boolean;
    audio: boolean;
    reasoning: boolean;
    promptCaching: boolean;
  };
  /** Définit exactement quels contrôles le formulaire doit rendre */
  supportedParameters: ParameterDefinition[];
  pricing: {
    inputPer1MTokens: number;
    outputPer1MTokens: number;
    cachedInputPer1MTokens?: number;
  };
}
Use code with caution.

B. Architecture Prototype vs Instance : Le Modèle "Detach-on-Edit" (Copy-on-Write maîtrisé)

Pour respecter votre vision métier (un prototype est un modèle réutilisable que l'utilisateur a le droit de faire diverger librement dans chaque workflow), tout en gardant une UX limpide dans toutes les fenêtres :
1. Structure de données d'une Instance d'Agent (WorkflowAgentNodeData) :
	• prototypeId: string | null (référence vers le prototype source dans Archi).
	• prototypeVersion: number (version du prototype au moment de l'instanciation).
	• llmConfig: LLMExecutionConfig (la configuration complète et autonome de l'instance — garantissant qu'un workflow reste 100 % exécutable même si le prototype est modifié ou supprimé).
	• customizedFields: Array<keyof LLMExecutionConfig> (liste explicite des champs que l'utilisateur a volontairement modifiés sur cette instance).
2. Comportement dans l'UI (Modale & Canvas) :
	• Tant qu'un champ n'est pas dans customizedFields, l'interface affiche un indicateur discret "Profil Prototype" (et peut proposer une action "Synchroniser avec le prototype" si le prototype a évolué depuis).
	• Dès que l'utilisateur modifie un paramètre sur la carte ou dans AgentConfigurationModal, le champ bascule automatiquement en état "Personnalisé (Workflow)" (customizedFields.push(field)), avec un bouton discret "Réinitialiser selon le prototype" à côté du champ.
	• Résultat : Zéro perte de données, autonomie totale de chaque workflow, et clarté absolue pour l'utilisateur.

C. Composant UI Polymorphe <LLMConfigForm /> (Single Source of Truth)

Plutôt que d'avoir un formulaire pour Archi, un autre pour AgentConfigurationModal, et un troisième pour l'inspecteur rapide du canvas (V2AgentNode), vous créez un seul composant piloté par le ModelDescriptor :
<LLMConfigForm
  config={agent.llmConfig}
  descriptor={selectedModelDescriptor}
  prototypeConfig={prototype?.llmConfig} // Optionnel (présent uniquement sur les instances)
  variant="full" | "compact"            // 'compact' pour les popovers de la carte, 'full' pour les modales
  onChange={handleConfigChange}
/>
• Auto-réconciliation au changement de modèle : Si l'utilisateur change le modèle d'un agent (ex: passe de gpt-5 à claude-4-5-sonnet), un hook reconcileConfigWithDescriptor(currentConfig, newDescriptor) :
	• Conserve les paramètres compatibles (temperature, maxTokens, systemPrompt).
	• Applique les valeurs par défaut du nouveau ModelDescriptor pour les nouveaux paramètres.
	• Nettoie automatiquement les paramètres devenus invalides ou mutuellement exclusifs (ex: désactive temperature si le nouveau modèle impose un thinkingBudget).

D. Architecture Backend : ModelCatalogService & Adapter.preparePayload()

1. Catalogue Hybride (ModelCatalogService) :
	• Couche 1 (Curated Registry) : Un registre TypeScript riche maintenu dans le repo contenant les modèles connus avec leurs supportedParameters précis et leurs tarifs (pricing).
	• Couche 2 (Dynamic Discovery) : Lorsqu'un utilisateur a une clé valide pour un fournisseur, le backend interroge périodiquement (cache TTL 6h) l'endpoint /models du provider via le CredentialVaultService.
	• Fusion : Si le provider expose un nouveau modèle inconnu (ex: gpt-5.2-2026-11), le service lui applique automatiquement le profil de capacités de sa famille (family: 'gpt-5') afin qu'il soit immédiatement utilisable dans l'UI sans attendre une release de code.
2. Défense en profondeur côté Adapter (ILLMProviderAdapter.normalizeRequest) :
	• Même si un ancien workflow sauvegardé en base MongoDB contient une configuration incohérente (ex: temperature: 0.8 + reasoningEffort: 'high'), l'adapter backend exécute systématiquement une passe de normalisation avant l'appel HTTP sortant, évitant tout crash en production ou dans les tâches planifiées de Tim.

