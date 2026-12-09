# PLAN-FEATURES — plan général A-IR-DD2 (2026-12-02)

> Ce fichier remplace `archis.md` (revue d'architectes externes du 02/12/2026, supprimée après
> analyse — conclusions consignées dans `analyse-retours-archis-2026-12-02.md`).
> Historique des jalons : `Guides/Features/HISTORY_SYNTHESIS/` · chantiers détaillés : `Guides/Features/<FEATURE>/`.

## 1. Cap produit (à valider avec le responsable)

A-IR-DD2 se positionne comme **constructeur + runtime de workflows d'agents IA** (famille
n8n-agents / CrewAI / Hermes), pas comme outil de contrôle d'agents de codage.
**Différenciateur visé** : un même workflow **visuel, testable et traçable**, utilisable
**en conversation comme en automatisation**, avec **contrôle humain et visibilité sur
l'exécution en direct** — à condition que le moteur le rende réellement fiable.
Propriétés mesurables qui doivent porter la valeur : exécutions reproductibles, contrôle des
permissions, auditabilité, reprise fiable, déploiement sécurisé simplifié.

## 2. Le gros sujet : deux modes d'exécution (décision d'architecture)

Constat (vérifié dans le code, archi 2) : **la boucle agentique tourne dans le navigateur**
(`runAgentLoop` appelé depuis `V2AgentNode` et `useAgentChat`) ; le worker durable backend
n'exécute que des outils. Conséquences : fermer l'onglet tue l'agent ; Tim (cron/webhooks) est
impossible ; un run « sans navigateur ouvert » n'existe pas pour les agents.

**Les deux modes à réconcilier :**

| Mode | Description | Aujourd'hui |
|---|---|---|
| **A — Run déterministe / background** | Le workflow s'exécute même **sans l'utilisateur connecté** (cron, webhook), persistant, rejouable, auditable. **Compte authentifié requis** : sans clé dans le vault, un invité ne peut pas lancer d'agent en arrière-plan (incompatible zero-secret J8-SEC — les secrets guest vivent en `sessionStorage` et disparaissent à la fermeture de l'onglet) | Partiel : outils seulement (`UserToolRun`), boucle LLM côté navigateur |
| **B — Live sur la carte** | L'utilisateur teste en direct son workflow et discute avec ses agents sur le canvas | Oui, mais couplé à la boucle navigateur (mode B tue le mode A) |

**Décision retenue** : un **seul moteur côté serveur** pour les deux modes (J10-RUNTIME) —
le « live » devient un run interactif lié à l'instance du nœud, le « suivi » un abonnement aux
événements du run avec **replay par numéro de séquence (`afterSeq`)** ; le navigateur n'est plus
qu'un client (`useRuntimeStore` / `useWorkflowRunSync`). Activation = **snapshot immuable
`WorkflowRelease`** : les runs exécutent le snapshot, jamais le brouillon du canvas. **Le snapshot
fige aussi le descripteur du modèle et les versions des outils/capacités utilisés** (une
dépréciation de modèle ne doit pas modifier silencieusement un workflow activé — le descripteur
est embarqué dans la release, avec `provenance`). Validation à l'activation : pas de cycle, clé
dans le vault, outils autorisés, budgets présents ; la **joignabilité momentanée du provider est
un préflight (warning), pas une condition de publication** (ne pas confondre configuration valide
et disponibilité instantanée). Les nœuds à modèles **locaux** ont un locus d'exécution
**explicite et distinct** : `executionLocus: 'browser'` = exécution sur l'appareil de
l'utilisateur (disponibilité = tant que son navigateur est ouvert), vs exécution serveur
(disponible 24/7) — le serveur ne voit pas le localhost de l'utilisateur. Durabilité au
**grain du tour LLM** (transcript en blocs persisté après chaque tour / `tool_result` ; reprise
par relecture ; clé d'idempotence `(runId, toolCallId)` — qui ne garantit pas seule l'absence de
doublons d'effets externes : état « résultat incertain » + idempotence déléguée au service externe
quand il la supporte, quarantaine réservée aux cas ambigus). Budgets par release (tours, tokens,
durée, appels d'outils, profondeur) + kill-switch + approbation humaine (`blocked`). Schedules
dans Mongo (claim atomique `findOneAndUpdate` sur `nextRunAt`, clé `scheduleId+fireTime`,
politique `missedRuns: skip|runOnce`) + webhooks HMAC — **invariant « Mongo seul » respecté**
(pas de Redis). Le verrou one-run-per-workspace est levé pour permettre **plusieurs runs
simultanés** (file + leases Mongo). Côté J9, prévoir un **validateur de compatibilité non
bloquant** : mode « brouillon » (canvas) tolérant vs mode « activation/release » strict, pour ne
pas bloquer l'itération rapide avant publication.

**Règle d'or pendant J9-LLM** : le chantier LLM ne rajoute **aucune** logique de boucle côté
front — le catalogue sert les deux runtimes.

## 3. Plan à jour (ordre de livraison)

| # | Feature | Statut | Dossier |
|---|---|---|---|
| J1–J7 | jalons fondations (auth, V2, persistance, Docker gateway, WS JWT, worker durable…) | ✅ faits | `Guides/Features/HISTORY_SYNTHESIS/` |
| **J8-SEC** | Zero-Secret Browser (BFF proxy LLM, vault write-only, 410, guest sessionStorage, CSP/DOMPurify, gates CI) | ✅ **clôturé 2026-12-01**, gate §9 GO, 0 CRITIQUE/HIGH | `Guides/Features/SECURITE/` |
| **J9-LLM** | Catalogue de modèles central + contrats sémantiques + adapters à jour. **Cœur** : US-J9-00 (quick wins bloquants) + 01–05 (descripteur, catalogue, contrat, normalisation, vague 1 Anthropic/OpenAI **avec parcours complet E2E sur un modèle prioritaire**) ; US-J9-06…10 (autres adapters, UI polymorphe, detach-on-edit, migration écrans) **en parallèle ou après** | 🟡 **en préparation** (backlog rédigé, revu par les archis) | `Guides/Features/J9-LLM/` |
| **J10-RUNTIME** | Moteur de runs serveur (releases immuables, file durable Mongo, Tim cron/webhooks, budgets, replay `seq`, vues Atelier/Supervision) — **recadré par RAPPORT-ARC-1 (2026-12-08)**, cf. `Guides/Features/J10-RUNTIME/` | 🔵 planifié — J9-LLM ✅ clos | `Guides/Features/J10-RUNTIME/` |
| **J11-MEDIAS** | Médias natifs cloud proxied (image/vidéo/maps via BFF), voix/Voxtral, matrice capabilities complète — specs prêtes dans `J9-LLM/backlog/capabilities-specifiques.md` | 🔵 planifié — après J10-RUNTIME (runtime serveur) ou en // si capacité | à créer |
| Quick wins bloquants avant J10 | **Revue/hardening sandbox Docker** : réseau **`none` par défaut**, **`restricted` par politique d'outil via egress filtré** (les contrats d'exécution distinguent déjà `none`/`restricted` ; la fonction native web search `test:web-search-py` a besoin d'egress — ne PAS appliquer `--network none` en bloc, ça casserait les fonctions natives) + cap-drop, non-root, montages read-only, limites CPU/mémoire — dernière surface d'attaque critique avant les runs autonomes, J8-SEC ayant verrouillé les secrets ; `express.json` 50mb global → limites par route ; supprimer `TaskLeaseService` en `Map` mémoire | 🔴 **bloquant J10** — US-J9-00 | `Guides/Features/J9-LLM/` |
| Fonctions natives | qualité + tests (référence `hello_test`), TS pur portable back/front | 🔵 | `Guides/Features/TOOLS/` |
| Liens entre agents/nœuds | champ `kind` sémantique sur les edges (aujourd'hui simple style visuel), instructions d'agent, persistance propre (hors chemin legacy) | 🔵 dépend de J10 (délégation) | `Guides/Features/WORKFLOWLINKS/` |
| Auto-save | sauvegarde auto du canvas | 🔵 quick win front | — |
| POC 5 robots | pages Archi/Bos/Com/Phil/Tim avec UX « jeu vidéo » inspirée **Blur** (HUD racing néon, vitesse, lisibilité extrême), en respectant la charte existante (`Guides/UX/APP_DESIGN.md`) — agent dédié `@14-designer-blur` | 🔵 | `Guides/UX/` |

## 4. Reports de sujets (volontairement différés)

- MCP côté serveur, handoff entre agents — **après** stabilisation permissions + observabilité (J10).
- RAG vectoriel / mémoire longue — après J10.
- RBAC multi-user, quotas/budgets par organisation — après J10 (budgets par release d'abord, dans J10).
- Marketplace de fonctions/agents — plus tard.
- Firecracker (microVM) en prod à la place des conteneurs Docker — à creuser (voir §5).
- Durcissement CSP (passer de Report-Only à enforce) — US dédiée post-J8 (tracée LOW dans `Guides/Features/SECURITE/insight/recommandations-architecte.md`).
- JWT de session `localStorage` (`auth_data_v1`) → cookie HttpOnly + rotation — **feature auth dédiée** (tracée MEDIUM).
- `POST /api/llm-configs` accepte encore `apiKey` en écriture (chemin canonique = `POST /api/llm/credentials`) — à désactiver post-J9.
- **Jalon infra Mongoose 9** (2026-12-08, URGENT sécurité) : 2 advisories CRITICAL sur le driver mongodb < 7.8.0 embarqué par mongoose 8 (lock mongodb 6.20.0) — GHSA-qmhq-mh7j-xr7c (SRV, non exploitable ici : URIs `mongodb://` uniquement) et GHSA-77w5-j825-v4qm (timeout). Aucun fix dans la ligne mongoose 8 ; fix = mongoose 9.13.3. Risques acceptés à péremption dans `scripts/ci/audit-gate.mjs` (`ACCEPTED_RISK_ADVISORIES`, expires 2026-12-31, le gate échoue si expiré). Branche dependabot prête (PR #111). **Dossier feature dédié : `Guides/Features/INFRA-MONGOOSE-9/` — prompt prêt `backlog/prompts-vibe/us-infra-01.prompt.md`** — à lancer en parallèle de J10 (ne bloque pas J10). ✅ **RÉSOLU 2026-12-09 — mergé PR #115 (`2d65d72`)** : mongoose 9.13.3 / driver mongodb 7.9.1 lockés, `ACCEPTED_RISK_ADVISORIES` vidée (échéance 2026-12-31 caduque), images CI `mongo:8.0`, runbook `Guides/Features/INFRA-MONGOOSE-9/runbook-mongoose-9.md` — **prérequis prod : MongoDB ≥ 7.0 avant rollout**.

## 5. Sujets à creuser

- **Sandbox Docker** : audit de contention réel (**bloquant avant J10**, US-J9-00) —
  capabilities retirées, `--network none`, montages read-only, limites CPU/mémoire, user non-root,
  chemins d'évasion. La passerelle dédiée est une bonne séparation de privilèges mais ne prouve
  pas seule la contention.
- **God component pendant J9-LLM** : règle impérative pour les agents codeurs — les composants UI
  de configuration LLM sont créés en **modules neufs et découplés** ; **aucune ligne ajoutée dans
  `V2AgentNode` (2 215 lignes) ni `App.tsx`** pendant J9.
- **Capacités des modèles inconnus** : ne jamais déduire les capacités d'un modèle de son seul
  nom/famille (`/models` fournit des ids, pas des capacités fiables) → profil **conservateur**
  + `provenance: 'inferred'` jusqu'à vérification explicite ; cache du catalogue isolé par
  (utilisateur, credential).
- **Normalisation jamais silencieuse** : les ajustements appliqués par `normalizeRequest` sont
  **signalés à l'utilisateur** (accepter/corriger), pas seulement loggés.
- **Cycle de vie des modèles** : découverte dynamique (`/models` providers via le vault, TTL),
  alias legacy, migration assistée des workflows/prototypes sauvegardés (`replacedBy`).
- **Multimodal & reasoning** : `contentParts`, thinking signé (signature), `reasoning_content`
  DeepSeek → canal `thinking` (reportés de J8-SEC §10 vers J9-LLM).
- **God components** : `V2AgentNode` 2215 lignes, `WorkflowCanvas`, `App.tsx` → split en US front dédiées.
- **Hygiène dette** : `as any` ×46, `console.log` ×94, ESLint en CI.
- **web_fetch** : `allowed_domains` + `max_uses` (risque d'exfiltration avec entrées non fiables) — **obligatoires dès la publication d'un workflow utilisant cet outil** (validation d'activation, esquissée dès J9 US-J9-05, bloquante avant les runs autonomes J10) ; ne restent à creuser que les politiques fines d'egress.
- **UX guest cross-onglet** : `sessionStorage` scopé à l'onglet → avertissement « session fermée » (déjà en place, US-SEC-08).

## 6. Sources et attribution (traçabilité)

- `analyse-retours-archis-2026-12-02.md` (analyse des 3 revues d'architectes externes, faits vérifiés contre le code).
- `Retour-plan-feature.md` (2026-12-02) — **attention à l'attribution** : ce fichier présenté comme « revue des archis » reprend en grande partie le texte du responsable mot pour mot (y compris « je n'ai pas vérifié… »). **Chaque point n'est donc pas une validation indépendante** : considérer les points attribuables au responsable comme des auto-constats, et ceux signés archis comme des validations externes. Ne pas surestimer le nombre de validations indépendantes.
- Second tour de recommandations (2026-12-02, complément de revue) intégré : politique réseau sandbox `none` par défaut / `restricted` par outil via egress filtré ; test de contrat **live optionnel nocturne** (clé de test) en complément des golden tests à fixtures ; critère d'acceptation US-J9-03 = multi-tour tool_use + thinking + web search ; `web_fetch` (`allowed_domains`, `max_uses`) obligatoire à la publication.
- `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` §10 (reports vers J9-LLM) et `insight/synthese-insights.md`.
- Backlog J9-LLM : `Guides/Features/J9-LLM/backlog/j9-llm-backlog.md`.
