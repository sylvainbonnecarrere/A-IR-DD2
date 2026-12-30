## Retours validés de maniere générale pour Guides\INSIGHTS\V2-STATE-INSIGHTS\Retour-plan-feature.md et la prochaine feature Guides\Features\J9-LLM.

1.  Points positifs
- Le contrat ModelDescriptor déclaratif, avec disables, visibleWhen, provenance et date de vérification.
- La normalisation normalizeRequest dans chaque adapter, qui journalise ses ajustements.
- Les extensions rétrocompatibles du contrat figé, et le repli émulé testé comme mode distinct.
- La règle « aucune boucle front ajoutée » et l'ordre des vagues d'adapters, du plus complexe au plus simple.
- Avis favorable sur les fondations, mais J9 est trop ambitieux pour être approuvé sans resserrer quelques règles. bonne architecture de catalogue; GO conditionnel, avec capacités inconnues par défaut et normalisation visible.
- La réconciliation Modes A + B via WorkflowRelease et afterSeq (J10-RUNTIME) : C'est la pièce maîtresse. Figer l'exécution sur un snapshot immuable (WorkflowRelease) tout en gardant le canvas comme client réactif via un replay par numéro de séquence résout d'un coup l'exécution en arrière-plan (Tim), la reprise sur incident et le débogage visuel en direct.
- L'invariant « Mongo seul » tenu jusqu'au bout : Le claim atomique (findOneAndUpdate) sur nextRunAt et les leases Mongo évitent l'ajout prématuré de Redis, gardant la stack opérationnellement lean et déterministe.
- La séparation executionLocus: 'browser' pour les modèles locaux : Traiter explicitement la contrainte réseau du localhost utilisateur dès le contrat d'architecture évite un piège classique des architectures cloud-hybrides.
- La discipline de séquencement (J8-SEC ✅ → J9-LLM 🟡 → J10-RUNTIME 🔵) : La règle d'or interdisant d'ajouter de la logique de boucle côté front pendant J9-LLM protège l'investissement de J10. Les reports (MCP serveur, RAG, RBAC, Firecracker) sont parfaitement justifiés.


2. Critiques et améliorations souhaitées
- Attention à l'effet « God Component » pendant J9-LLM : Vous avez identifié V2AgentNode (2 215 lignes). Lors de l'intégration des formulaires dynamiques de J9-LLM, imposez aux agents codeurs de créer les composants UI de configuration en isolation stricte (nouveaux modules découplés) plutôt que d'ajouter une seule ligne dans V2AgentNode ou App.tsx.
-  La migration des workflows existants lors du passage à WorkflowRelease (J10) : Prévoyez dès J9 un validateur de compatibilité non bloquant (« mode brouillon » tolérant vs « mode activation/release » strict) pour que les utilisateurs ne se sentent pas bloqués lorsqu'ils itèrent rapidement sur le canvas avant de publier une release.
- Le quick win Sandbox Docker (--network none, capabilities, non-root) : Ne le laissez pas glisser. Maintenant que J8-SEC verrouille les secrets, l'isolation réelle du conteneur d'exécution est la dernière surface d'attaque critique avant d'ouvrir les runs autonomes en J10.
- Ne déduisez pas les capacités d’un modèle inconnu de son seul nom ou de sa famille. /models fournit souvent des identifiants, pas des capacités fiables : modèle découvert = capacités conservatrices jusqu’à vérification explicite. Isolez aussi le cache par utilisateur et credential.
- La normalisation ne doit pas corriger silencieusement la configuration. Logger les changements ne suffit pas : signalez-les à l’utilisateur et permettez de les accepter ou les corriger; sinon, un réglage demandé peut être supprimé sans qu’il le sache.
- Réduisez le risque de tunnel de livraison. Validez d’abord le parcours complet avec un modèle et un provider prioritaires, puis élargissez les adapters. Les dix providers, le multimodal, les formulaires et le détachement des prototypes font un jalon très chargé; je différerais J9-09 si ce besoin n’est pas déjà avéré.
- L'adapter Anthropic serveur est un « lift & shift fidèle »… des anciens défauts :
Il utilise toujours le type computer_2025_01 pour web search et fetch. La doc donne web_search_20250305 (ou _20260209, _20260318) et web_fetch_20250910 (ou _20260209, _20260309, _20260318).
Il envoie response_format, alors que la doc donne output_config.format.
max_tokens reste figé à 4096.
Les blocs server_tool_use et web_search_tool_result sont ignorés. Or la doc exige de renvoyer encrypted_content tel quel en multi-tours.
Avec les versions _20260209 et suivantes, allowed_callers vaut par défaut code_execution et exige un modèle compatible. Pour du web search direct, il faut ["direct"].
- Le catalogue llmModels.ts est resté en Claude 4.x. La doc liste les 5.x (claude-sonnet-5-5, claude-opus-5-5, claude-haiku-5-5).
- US-J9-03 ne couvre pas tout le round-trip. Dans formatMessages, un message assistant avec toolCalls perd son texte. Les blocs thinking signés doivent aussi être renvoyés avec les tool_use, et les blocs de web search côté serveur ne sont pas gérés.
- J9 embarque beaucoup de changements, certains points manquent de détail et d'attention. Notamment sur la carte du workflow, les agents ont des boutons correspondant aux capabilities avec lesquelles l'utilisateur peut interagir. Il faut parfois les créer en respectant le code couleur des capabilities et le consigner dans la charte graphique de Guides\UX\ELEMENTS.md. 
- J9 est trop long avant J10. Seules les US 01 à 05 sont réellement prérequises pour J10 (descripteur, catalogue, contrat, normalisation, Anthropic/OpenAI). Les US 06 à 10 (Gemini, xAI, UI polymorphe, detach-on-edit, migration des écrans) peuvent passer en parallèle ou après. Les contrats de J10 (états de run, WorkflowRelease, événements) sont du domaine pur et peuvent démarrer dès maintenant.
- Le catalogue est dynamique et par utilisateur. Une release doit donc figer le descripteur du modèle : une dépréciation ne doit pas modifier silencieusement un workflow activé. Les modèles inconnus recevant un « profil de famille » doivent être marqués provenance: inferred avec un comportement prudent, sinon on retrouve des 400.
- Le texte parle encore de « claude-4.5 », alors que la doc courante liste les modèles 5.x.
Contradiction à lever : le plan annonce des runs en arrière-plan « guest, cron, webhook ». Or sans clé dans le vault, un guest ne peut pas faire tourner un agent en arrière-plan. Je n'ai pas vérifié comment les clés guest sont transmises, mais ce cas me paraît incompatible avec le zero-secret : réservez le mode background aux comptes authentifiés.
- « Provider joignable à l’activation » confond configuration valide et disponibilité momentanée; faites-en un préflight, pas une condition de publication.
- executionLocus: 'browser' reste ambigu pour des runs autonomes : distinguez clairement exécution sur l’appareil de l’utilisateur et exécution serveur, avec leurs limites de disponibilité.
- Snapshot immuable doit aussi figer ou référencer précisément les versions des outils et des capacités utilisées. La clé (runId, toolCallId) ne garantit pas, seule, l’absence de doublons d’effets externes.