# Proposition v4 — Capabilities hors des paramètres LLM + plan de correction J9 à périmètre complet

**Statut : VALIDÉE par le responsable le 2026-12-04** (plan satisfaisant + 4 décisions :
Q1 = option A, Q2 = médias cloud en J10 avec solution préparée, Q3 = option a (hard),
Q4 = option a (W5)). Le découpage en US est acté dans le backlog §11 (US-J9-11…20).
Option **B validée** (capabilities **prototype-level ET agent-level**, source = descripteur
modèle ∩ provider). Cette v4 couvre **tout le périmètre de l'application** demandé par
`erreurs/Corrections.md` (222 lignes, commit `93a9523`) : PRs ouvertes, erreurs JS, fenêtre
Paramètres LLM, gestion des capabilities (livrables QA a–i). **Aucun découpage en US ici** :
il interviendra après validation de ce document, avec pour chaque US un flag « livrable
testable par la QA ? ».

Références code inspectées sur `main` @ `93a9523` (+ PR #79) : `SettingsModal.tsx`,
`LLMConfigModal.tsx`, `AgentFormModal.tsx`, `AgentConfigurationModal.tsx`,
`components/llm/LLMConfigForm.tsx`, `V2AgentNode.tsx`, `WorkflowCanvas.tsx`,
`llmModels.ts`, `hooks/useModelCatalog.ts`, `hooks/useResolvedLLMConfig.ts`,
`services/runtimeConfigRepository.ts`, `services/llmConfigService.ts`,
`utils/llmProviderUtils.ts`, `utils/localEndpointValidation.ts`, `utils/apiClient.ts`,
`utils/authSessionService.ts`, `hooks/useWorkflowRuntimeState.ts`,
`backend/src/domain/llm/modelDescriptor.ts`, `backend/src/routes/llm-models.routes.ts`,
`backend/src/routes/llm-configs.routes.ts`, `backend/src/models/LLMConfig.model.ts`,
`node_modules/@reactflow/core@11.11.4` (cause racine warning 002).

---

## 1. Décision retenue et invariants (rappel de l'option B, précisée)

**Les capabilities appartiennent au modèle (descripteur) ∩ provider (capacités déclarées par
l'adapter serveur / statut vault) — jamais au compte.** Elles sont **persistées à deux
niveaux**, héritables :

1. **Prototype** (`AgentPrototype.capabilities: LLMCapability[]`) : jeu par défaut du
   prototype ; un prototype transformé en **template** transporte ses capabilities sur tous
   les workflows qui l'instancient (spec utilisateur n°1).
2. **Instance d'agent** (`AgentInstance.configuration_json.capabilities`) : surcharge par
   agent ; plusieurs agents d'un workflow partagent le prototype puis ajustent finement
   (spec utilisateur n°2). La surcharge est tracée dans `customizedFields` (US-J9-09 / PR
   #70).

**Paramètres LLM (SettingsModal)** = provider + toggle activé + clé/endpoint (write-only) +
statut vault. **Plus d'éditeur de capabilities** (QA test 1 / livrable a).

**Règle de résolution runtime** (une seule, partout) :
`effective = instance.capabilities (si custom) ?? prototype.capabilities ?? descripteur(modèle).capabilities ∩ provider`.
L'ancien champ `LLMConfig.capabilities` (provider-level, `Record<string,boolean>`) **n'est
plus jamais lu à l'exécution** ; il reste accepté en lecture/écriture pour rétrocompatibilité
(contrat gelé), le front cesse de l'envoyer.

**Invariants non négociables** : contrat `backend/src/domain/llm/` gelé (ajouts
rétrocompatibles uniquement) ; zero-secret browser (aucune clé au navigateur, vault
write-only) ; aucune logique d'agent-loop ajoutée au front pendant J9 (règle d'or) ;
garde-fous `web_fetch` (`allowed_domains`/`max_uses`) restent bloquants (422) à
l'activation ; CI gates toutes vertes ; recette manuelle rejouée avant merge (DoD §8 :
compte neuf / existant / guest, scénarios nominaux + erreurs attendues avec codes HTTP).

---

## 2. Inventaire des griefs → solution (mapping complet)

| # | Grief (Corrections.md) | Solution | Où | Statut |
|---|---|---|---|---|
| 1 | 5 PRs ouvertes (deps + #70 + #71) | §4.1 — décision proposée par PR | backlog §10 | proposé |
| 2a | CSP inline (index):4/:19 + csp-report 404/NotSameOrigin + warning RF 002 au démarrage | CSP/csp-report **déjà corrigés dans #75** (`0720dbf`) → redéployer main ; RF 002 = faux positif StrictMode prouvé → **corrigé PR #79** | vite.config.ts, server.ts, WorkflowCanvas.tsx | fait / à redéployer |
| 2b | `GET /api/runs` 401 ×3 en navigation (compte connecté) | §4.3 — diagnostic + anti-spam post-échec refresh | useWorkflowRuntimeState, apiClient | proposé |
| 3a | Champ clé `type=password` → popup navigateur | champ `text` + `autoComplete=off` | **corrigé PR #79** | fait |
| 3b | LLM local LAN `192.168.56.1:1234` bloqué (loopback-only US-SEC-06) | §4.11 — assouplissement contrôlé (IP privées littérales + allowlist optionnelle), **décision sécurité à valider** | localEndpointValidation.ts | proposé |
| 4a | Settings LLM affiche/enregistre des capabilities | §4.4 — retrait éditeur + front n'envoie plus le champ + backend ne le lit plus à l'exécution (QA test 1) | SettingsModal, llmConfigService, llm-configs.routes, runtimeConfigRepository | proposé |
| 4b/e/f/g | Pas de liste complète de modèles en création de prototype ; capabilities pas dynamiques ni à jour | §4.5/§4.6 — select modèle depuis `GET /api/llm/models` (actifs, alias, deprecated), capabilities = descripteur(modèle) ∩ provider, persistées prototype + instance (QA tests 2, 3, 4) | AgentFormModal, AgentConfigurationModal, useModelCatalog/useResolvedLLMConfig | proposé (dépend #71) |
| 4b (boutons) | Boutons live du bloc agent (image/vidéo/maps/web) pas liés aux capabilities du modèle | §4.7 — visibilité = capability effective résolue, mappée par bouton, + formulaire adéquat par modèle/provider (QA test 3) | V2AgentNode.tsx:2027-2125 | proposé |
| 4c | Nouvelles capabilities non gérées (ex. commande vocale) | §4.8 — `capabilities-specifiques.md` (créé), traité en fin de jalon | backlog/capabilities-specifiques.md | créé |
| 4h | Limiter prix/tokens par instance d'agent | §4.9 — champ dans le bloc « Paramètres du modèle » + plafond persisté + enforcement proxy | LLMConfigForm, AgentConfigurationModal, llmOrchestrationProxy | proposé |
| 4i | Intégrer Amazon (Bedrock) + modèle Ergo | §4.10 — nouveau provider cloud (adapter SigV4, proxy uniquement) | backend adapters/registry + enums + descripteurs | proposé |

---

## 3. Deux vocabulaires de capabilities à réconcilier (point d'architecture)

Aujourd'hui coexistent :

- **`ModelCapabilities` (descripteur, contrat gelé)** : `streaming, toolCalling,
  strictStructuredOutputs, vision, audio, reasoning, promptCaching` — booleans.
- **`LLMCapability` (enum UI front)** : `Chat, FileUpload, URLAnalysis, ImageGeneration,
  ImageModification, WebSearch, FunctionCalling, OutputFormatting, Embedding, OCR,
  Reasoning, CacheOptimization, CodeSpecialization, VideoGeneration, MapsGrounding,
  WebSearchGrounding, ExtendedThinking, PDFSupport, StructuredOutputs, WebFetchTool,
  WebSearchToolAnthropic`.
- **Capabilities déclarées par l'adapter serveur** (`/api/llm/credentials/status` →
  `capabilities: ['chat','tools','web_search',…]`, mappées par
  `SERVER_CAPABILITY_TO_LLM_CAPABILITY` dans `runtimeConfigRepository.ts`).

**Solution** : un **mapping explicite et testé** `descriptor.capabilities → LLMCapability[]`
(ex. `vision → [FileUpload, URLAnalysis, OCR]`, `audio → [commande vocale]`…), étendu de
champs **rétrocompatibles** dans `ModelCapabilitiesSchema` pour les médias natifs
(`imageGeneration`, `imageModification`, `videoGeneration`, `mapsGrounding`,
`webSearchGrounding`, `webFetch`, `webSearchTool`, `voiceInput` — tous
`z.boolean().default(false)`, donc additif pur + miroir front + gate miroir CI). Toute
capability du descripteur **sans mapping UI** tombe dans `capabilities-specifiques.md`
(pas de perte silencieuse). Le filtre provider reste : `serverHas(cap)` ∩ descripteur.

---

## 4. Solutions détaillées

### 4.1 Les 5 PRs ouvertes (Corrections.md §1 — numéros actuels : #76, #77, #78, #70, #71)

| PR | Contenu | Décision proposée |
|---|---|---|
| #76 | dependabot mongoose 8.24.9 → **9.13.1** (backend, major) | **Reporté** (major 8→9 à évaluer séparément). **Mais** l'advisory HIGH GHSA-25v4-hrwm-qj9f sur mongoose ≤8.24.9 bloque `Backend Audit` → patch intermédiaire **8.24.12** livré dans **PR #80** (dans la plage `^8.24.9`, aucun breaking). #76 reste ouverte pour l'évaluation du major. Log §10. |
| #77 | dependabot vite 8.3.5 → 8.4.0 | **Merger** après CI verte (minor dev-dep, lockfile seul). |
| #78 | dependabot zustand 5.0.15 → 5.1.0 | **Merger** après CI verte (minor, lockfile seul). |
| #70 | US-J9-09 detach-on-edit (`prototypeId`, `prototypeVersion`, `customizedFields`) | **Dégeler, rebase sur main, review, merger en premier** : US-J9-13 (surcharge capabilities tracée dans `customizedFields`) en dépend. Gel maintenu jusqu'à ce que les correctifs §4.4–4.7 soient prêts à être testés dessus. |
| #71 | US-J9-10 migration écrans depuis le catalogue (suppression `llmModels.ts`) | **Dégeler, rebase, review, merger juste après #70** : §4.5/§4.6 (select modèle dynamique + capabilities descripteur) s'appuient dessus. |

### 4.2 Erreurs JS au démarrage (Corrections.md §2a)

- **CSP inline `(index):4`/`(index):19` + `POST /api/csp-report` 404/NotSameOrigin** :
  **déjà corrigés dans PR #75 (`0720dbf`)** — hashes sha256 (importmap calculée, preamble
  épinglée) dans le header CSP de `vite.config.ts` **et** helmet `server.ts`,
  `report-uri /api/csp-report` relatif + proxy Vite `/api` → `:3001`. **L'env QA testait
  un build antérieur** : redéployer `main` courant (procédure validée : `git pull`, rebuild
  front si `dist/` servi, restart backend ; **pas** de `npm ci`, **pas** de regénération de
  secrets). Smoke : header CSP avec les 2 hashes, `GET :4000/api/health` → 200 via proxy.
- **Warning React Flow 002 (`WorkflowCanvas.tsx:1285`)** : cause racine **prouvée** dans
  `@reactflow/core@11.11.4` : `useNodeOrEdgeTypes` émet error002 quand
  `shallow(prevKeys, keys) === true` ; sous React 19 `StrictMode` (`index.tsx:8`) le
  `useMemo` est double-invoqué au montage → le warning part **systématiquement**, même avec
  `NODE_TYPES`/`EDGE_TYPES` gelés au niveau module (lignes 80-84, passés à 1299-1300).
  **Corrigé dans PR #79** : `onError` sur `<ReactFlow>` filtre le code `'002'`, les autres
  codes restent logués. Alternative (upgrade reactflow) écartée : risque régression canvas.
- **Ligne React DevTools** : info non bloquante (console.info), ignorée.

### 4.3 `GET /api/runs` 401 ×3 en navigation, compte connecté (Corrections.md §2b)

Mécanisme actuel : `useWorkflowRuntimeState` ne appelle plus `/api/runs` sans session
stockée (guest/hydratation — correctif vague 1). Pour un compte connecté, le flux est :
apiClient 401 → **une** tentative de refresh dédupliquée
(`refreshStoredSessionAccessToken`, promesse partagée `refreshStoredSessionPromise`) →
retry avec le nouveau token ; si le refresh échoue (refresh token expiré), session clear +
`emitAuthSessionDegraded` + le 401 remonte (console). Les 3×401 observés = soit (a) appels
parallèles avant que la promesse de refresh soit posée, soit (b) poll 30 s répété après un
échec de refresh définitif, soit (c) `JWT_EXPIRATION` très court dans le `.env` QA
(défaut backend `24h`, `backend/src/config/environment.ts:59`).

**Solutions proposées** :
1. Anti-spam : après un échec de refresh, poser un flag `runSyncSuspended` par workflow —
   ne plus re-poller `/api/runs` tant qu'aucune reconnexion n'est détectée (évite la rafale
   de 401 toutes les 30 s) ; reprendre au prochain événement WS de session.
2. Sérialiser le premier appel : poser `refreshStoredSessionPromise` **avant** de lancer
   les requêtes parallèles (déjà le cas côté apiClient ; vérifier qu'aucun autre client
   axios brut ne bypass l'intercepteur — `requestAccessTokenRefresh` utilise axios brut sans
   intercepteur, OK car endpoint refresh non protégé).
3. Diagnostic QA demandé : relever `JWT_EXPIRATION` de l'env QA + âge de la session au
   moment des 401 ; si < 24h, les 401 sont un comportement attendu (reconnexion), le flag
   anti-spam suffit.
4. Tests : e2e jest — token expiré → 1 refresh → retry OK ; refresh expiré → clear +
   dégradation + poll suspendu (compteur d'appels stable).

### 4.4 Paramètres LLM sans capabilities (livrable a / QA test 1) — cœur de l'option B

- **Front** : supprimer le bloc toggles de `SettingsModal.tsx:855-877` (et
  `handleCapabilityToggle` :371) ; `llmConfigService.upsertLLMConfig` cesse d'envoyer
  `capabilities` (champ retiré du payload, lignes ~182/206) ; guest idem (sessionStorage).
- **Backend** : `llm-configs.routes.ts` upsert continue d'accepter le champ (Zod
  `capabilities` optional, contrat/rétrocompat) mais **l'ignore à l'exécution** ;
  `runtimeConfigRepository.mergeCapabilities` (ligne 178, appelé en 216) est retiré du
  chemin de boot — le provider-level n'alimente plus rien.
- **Migration** : au prochain save d'un provider, le champ vaulté est laissé tel quel en
  base (non lu) ; aucune écriture destructive. Note de migration dans le backlog.
- **Statut vault (demande archi)** : l'onglet LLM affiche par provider : `enabled`,
  `hasApiKey` (vault), `maskedHint`, et les **capacités déclarées par l'adapter serveur**
  (`/credentials/status.capabilities` → `serverHas`) — utilisées **uniquement comme
  filtre ∩** avec le descripteur du modèle choisi ailleurs, jamais persistées ni éditées.
- **Tests** : SettingsModal sans éditeur de capabilities ; save sans le champ → 200 ;
  `runtimeConfigRepository` sans `mergeCapabilities` ; test de non-régression
  `hasForbiddenSecretKey` intact.

### 4.5 Catalogue de modèles dynamique — prototypes ET instances (livrables e/f/g, QA tests 2-4)

- Remplacer `LLM_MODELS[provider]` (statique, `llmModels.ts`, périmé — cause du « pas de
  liste complète » en création de prototype, `AgentFormModal.tsx:108`) par
  **`useModelCatalog()`** (`GET /api/llm/models`, scoping userId) dans `AgentFormModal` **et**
  `AgentConfigurationModal` : modèles `active` du provider, triés, badges
  `deprecated`/`replacedBy` (bannière `ModelDescriptorBanners` déjà livrée US-J9-08),
  alias legacy résolus (`useResolvedLLMConfig.resolveAlias`).
- Au changement de provider : le select modèle se **met à jour dynamiquement** ; si le
  modèle courant est hors catalogue → alias résolu ou premier modèle actif.
- Au choix du modèle : `descriptor.capabilities` (via `useResolvedLLMConfig`) pilote
  l'éditeur de capabilities → **toutes les capabilities du modèle apparaissent
  dynamiquement** (QA test 2/3) ; défaut = toutes supportées ∩ provider ; `Chat` toujours
  inclus.
- Persistance : prototype → `AgentPrototype.capabilities` (propagé aux templates) ;
  instance → `configuration_json.capabilities` + `customizedFields` (PR #70).
- Locaux (Ollama/LMStudio) : le catalogue hybride inclut les modèles détectés du endpoint
  local (`getLMStudioMergedModels` existe dans `llmModels.ts` — à brancher sur le catalogue
  hybride côté `modelCatalog.service.ts` si absent).
- **Dépendance** : PR #71 (migration écrans + suppression `llmModels.ts`) — merger d'abord.

### 4.6 Niveaux prototype + agent (option B) — résolution et runtime

- **Prototype** (`AgentFormModal`) : éditeur capabilities = descripteur(modèle) ∩ provider
  (§3), persisté `AgentPrototype.capabilities`, templatable.
- **Instance** (`AgentConfigurationModal`, onglet Configuration) : hérite du prototype
  (`instance.capabilities` vide → prototype, déjà amorcé lignes 180-183), peut surcharger ;
  surcharge tracée dans `customizedFields.capabilities` (PR #70). Au changement de modèle,
  si non customizé → re-dérivation du nouveau descripteur (jamais depuis l'ancien champ
  provider).
- **Runtime** : `effective = instance ?? prototype ?? descripteur ∩ provider`
  (résolveur unique, testé) ; `mergeCapabilities` retiré du boot (§4.4) ; garde-fous
  web_fetch lisent `AgentInstance.capabilities` (inchangé, 422 à l'activation).
- **Backfill** (US de migration) : anciens agents sans capabilities → dérivées du
  descripteur de leur modèle à la première édition (jamais du champ provider).

### 4.7 Boutons live du bloc agent sur le canvas + formulaires (livrable b / QA test 3)

Aujourd'hui `V2AgentNode.tsx:2027-2125` : `mediaActionsAvailable = !cloudProxied` masque
image/vidéo/maps pour **tout** provider cloud ; webSearch/webFetch = `!cloudProxied ||
serverHas(...)` ET `effectiveAgent.capabilities.includes(...)`.

**Cible** : visibilité d'un bouton = **capability effective résolue** (§4.6) mappée :

| Bouton (ligne ~) | Capability requise | Formulaire/panel associé |
|---|---|---|
| Image (2027) | `ImageGeneration` ou `ImageModification` | `ImageGenerationModal` (options image : ratio, taille — **par modèle/provider**, ex. Gemini vs OpenAI) |
| Vidéo (2045) | `VideoGeneration` | panel vidéo (`VideoGenerationContent`) |
| Maps (2062) | `MapsGrounding` | panel maps |
| Web search grounding (2079) | `WebSearchGrounding` | `WebSearchGroundingPanel` + `WebSearchParamsModal` |
| Web fetch (2096) | `WebFetchTool` | paramètres garde-fous (422 si manquants) |
| Web search tool Anthropic (2114) | `WebSearchToolAnthropic` | panel dédié |

- **Formulaire adéquat par modèle** (complexité soulignée par la QA) : options spécifiques
  persistées par instance dans `configuration_json.capabilityConfig:
  Record<LLMCapability, Record<string, unknown>>` (champ optionnel, rétrocompatible) ;
  chaque panel lit ses options là + défauts du descripteur/provider. Ex. création d'image
  Gemini (modèle image dédié, aspect ratio) vs OpenAI (gpt-image-*, `quality`, `size`).
- **Règle cloud proxied** : le proxy J9 reste **text-only** (contrat gelé) → les médias
  natifs (image/vidéo/maps exécutés côté provider en direct navigateur) restent **non
  disponibles en cloud proxied** (`mediaActionsAvailable = !cloudProxied` conservé pour
  eux), mais les **tools natifs serveur** (web_search/web_fetch exécutés par l'adapter via
  le proxy) deviennent pilotés par le descripteur ∩ adapter, plus par le seul flag
  `!cloudProxied`. C'est exactement ce que demande la QA (boutons Gemini image etc. :
  si le média doit rester dispo en cloud, il faudra proxifier ces appels — **reporté J10**,
  tracé dans `capabilities-specifiques.md`).
- Le bouton ouvrant le panel lié teste le **formulaire de la capability de ce modèle**
  (QA test 3 : ouvrir le panel, vérifier le formulaire).

### 4.8 Capabilities non encore gérées (livrable c)

Fichier créé : `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md` — y lister toute
capability du descripteur sans mapping UI/implémentation (ex. **commande vocale pour les
prompts** = `descriptor.capabilities.audio` / `voiceInput`). Règle : aucune capability ne
reste silencieuse ; ce fichier est revu à chaque US et vidé en fin de jalon (soit implémenté,
soit reporté J10 avec owner).

### 4.9 Limite de coût / tokens par instance d'agent (livrable h)

- `LLMExecutionConfig.maxTokens` existe déjà (descripteur, `LLMConfigForm`) : le rendre
  **éditable par instance** dans le bloc « Paramètres du modèle XXX » de l'onglet
  Configuration (`AgentConfigurationModal` ~753 + `LLMConfigForm`), persisté dans
  `configuration_json.llmExecutionConfig.maxTokens`, clampé à `descriptor.limits.maxOutputTokens`.
- **Plafond de coût** : nouveau champ optionnel `configuration_json.maxCostUsd` (rétrocompatible)
  + prix du descripteur (`pricing.inputPerMillion/outputPerMillion`) ; enforcement côté
  proxy `llmOrchestrationProxy` : avant l'appel, somme des usages déjà enregistrés pour cet
  `agentInstanceId` (`recordUsage` existe) + estimation ; au dépassement → arrêt du run avec
  chunk d'erreur dédié (ajout rétrocompatible au contrat SSE) et statut `budget_exceeded`.
- **QA testable** : définir maxTokens=100 sur une instance → run stoppé proprement avec
  message clair ; définir maxCostUsd → idem.

### 4.10 Amazon (Bedrock) + modèle « Ergo » (livrable i)

Nouveau provider cloud **Amazon Bedrock** :
- Backend : adapter `bedrock.adapter.ts` (SigV4 via `@aws-sdk/client-bedrock-runtime`,
  Converse API), entrée registre + alias + endpoint `/models` catalogue, descripteurs
  curatés (famille Nova + **Ergo**), enums à étendre **comme pour GLM (PR #72)** : front
  `LLMProvider`, Mongoose `LLMConfig.provider`, Zod upsert, contrat credentials provider —
  pattern éprouvé, contrat `domain/llm/` non touché (ajouts d'enum rétrocompatibles).
- Cloud → **proxy uniquement** (aucun fetch direct front, `guard-no-provider-fetch`
  inclut les domaines AWS), clé vault write-only, statut `hasApiKey`.
- Coût : US dédiée (adapter + registre + descripteurs + tests golden) — à planifier après les
  correctifs QA bloquants ; peut aussi être reportée J10 si la QA le valide.

### 4.11 LLM locaux sur LAN — assouplissement contrôlé de US-SEC-06 (Corrections.md §3b) ⚠️ décision sécurité

Constat : `localEndpointValidation.ts` n'accepte que `localhost`/`127.0.0.1`/`[::1]` →
`http://192.168.56.1:1234` (Ollama sur une autre machine du LAN) est refusé : **régression
fonctionnelle** pour les LLM locaux LAN (QA la considère comme une casse).

**Proposition** (à valider, car assouplissement d'une règle J8-SEC) :
- Autoriser en plus les **IP littérales privées/loopback** : `127/8`, `10/8`, `172.16/12`,
  `192.168/16`, `169.254/16` (link-local), `::1`, `fc00::/7` (ULA), `fe80::/10` — parsing
  strict (formes déguisées refusées : IPv4 décimal/hex/octal `2130706433`, IPv6 longues),
  port explicite requis, `http(s)` uniquement, **aucun credential dans l'URL**.
- Hostnames : toujours refusés hors `localhost` (pas de DNS côté client → DNS rebinding) ;
  **allowlist optionnelle** de hostnames précis via variable publique
  `VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS` (ex. `ollama.lan,lmstudio.lan`, servie par `define`,
  non secrète, documentée `.env.example`).
- **Risque accepté et documenté** : le navigateur de l'utilisateur peut joindre son propre
  LAN (c'est le but — NAS/serveur Ollama) ; les IP **publiques** restent refusées (SSRF
  externe bloquée). Log §10 + note d'amendement US-SEC-06 dans le README SECURITE.
- Backend : vérifier que la validation serveur équivalente (`backend/src/services/urlValidator.ts`
  et le chemin `validate-provider` pour endpoints locaux) suit la même politique.
- Tests : `192.168.56.1:1234` valide ; `8.8.8.8`/`2130706433`/`localhost.evil.com`/`user:pass@10.0.0.5`
  refusés ; `[fe80::1]:11434`, `[fd00::1]:1234` valides ; allowlist `ollama.lan` valide si configurée.

---

## 5. Séquencement proposé (waves — le découpage formel en US suivra la validation)

| Wave | Contenu | Dépendances | QA testable ? |
|---|---|---|---|
| W0 (fait) | PR #79 (§4.2 RF 002, §4.3a champ texte) ; v3 doc + `capabilities-specifiques.md` | — | oui (console propre, champ texte) |
| W1 | Redeploy main chez QA (CSP #75 vivant) ; merge #77, #78 ; décision #76 (report) ; §4.3 anti-spam 401 ; §4.11 LAN (si validé) | W0 | oui (console, 401, LAN local) |
| W2 | Merge #70 puis #71 (rebase + review) | W1 | partiellement (écrans encore sans caps dynamiques) |
| W3 | §4.4 settings sans capabilities ; §4.5 catalogue dynamique prototype+instance ; §4.6 niveaux prototype/agent + runtime ; §4.7 boutons canvas + formulaires | W2 | **oui — QA tests 1, 2, 3, 4** |
| W4 | §4.9 limite tokens/coût instance ; §4.8 vidage `capabilities-specifiques.md` ; backfill §4.6 | W3 | oui (QA test h) |
| W5 | §4.10 Amazon Bedrock/Ergo | W3 (peut glisser J10) | oui (nouveau provider dans la liste) |

Règles de parallélisation (méthodologie) : fichiers disjoints ; même fichier → premier
merge gagne, l'autre rebase ; pas de force-push sur les branches PR. Chaque US livrant une
fonctionnalité visible déclare ses **scénarios de recette manuelle** (DoD §8) et le
responsable rejoue le scénario nominal sur un build courant avant demande de merge.

## 6. Critères d'acceptation globaux (rappel des livrables QA)

- **QA test 1 (d)** : modale Paramètres/Paramètres LLM : aucune capability affichée ni
  enregistrée.
- **QA test 2 (e)** : prototype create/edit — select modèle dynamique (tous les modèles
  actifs à jour), capabilities du modèle affichées dynamiquement à son choix,
  sélectionnables et enregistrées.
- **QA test 3 (f)** : idem sur « configuration de l'instance » (onglet Configuration) +
  bouton de capability sur le bloc agent du canvas (ex. image) → panel ouvert → formulaire
  conforme au modèle.
- **QA test 4 (g)** : listes modèles et capabilities à jour dans gestion prototypes et
  instances.
- **(h)** : champ limite tokens/coût dans « Paramètres du modèle XXX », effectif au run.
- **(i)** : Amazon/Ergo présent dans la liste des providers (si W5 retenue).
- Non-régression : guest (sessionStorage + wipe), 422 garde-fous web_fetch, contrat gelé
  (0 ligne supprimée, ajouts purs), zero-secret (guards PASS), CI 100 % verte, recette
  manuelle compte neuf / existant / guest rejouée.

## 7. Décisions du responsable (2026-12-04) — actées

1. **§4.11 LAN = option A** : IP privées/loopback littérales autorisées (formes déguisées,
   hostnames externes, credentials dans l'URL toujours refusés) + allowlist optionnelle
   `VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS` + amendement documenté d'US-SEC-06 → **US-J9-19**.
2. **§4.1** : #77/#78 (minor deps) mergées dès CI verte ; patch mongoose 8.24.12 via PR #80
   (fait) ; major #76 ouvert pour évaluation séparée.
3. **§4.7 médias cloud** : les médias natifs restent **masqués en cloud proxied** en J9
   (proxy text-only) ; la proxification est **reportée J10 avec une solution déjà préparée**
   (spec dans `capabilities-specifiques.md` — on ne se retrouvera pas coincé en J10) →
   web_search/web_fetch natifs deviennent descripteur ∩ adapter en J9 → **US-J9-15**.
4. **§4.9 plafond** = **option a (hard)** dès J9 : run stoppé au dépassement, chunk d'erreur
   dédié (ajout rétrocompatible SSE) + statut `budget_exceeded` → **US-J9-16**.
5. **§4.10 Amazon/Ergo** = **option a** : wave W5 de ce plan → **US-J9-20**.
6. **§4.3** : diagnostic côté QA (`JWT_EXPIRATION` de l'env ; défaut backend 24h) + anti-spam
   post-échec refresh → **US-J9-18**.
