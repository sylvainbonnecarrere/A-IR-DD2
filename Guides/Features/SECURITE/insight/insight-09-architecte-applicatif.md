# Insight `09-architecte-applicatif` — clôture US-SEC-00 (contrats purs du proxy LLM)

Pistes non bloquantes, à voter en revue de jalon J8-SEC.

## 1. Garde-fou zero-secret en deux niveaux (déjà posé, à propager)

`UnifiedChatRequestSchema` strippe les clés inconnues au parse + `hasForbiddenSecretKey()`
détecte les clés de secret dans le corps brut. Propager ce pattern à toutes les routes
sensibles (US-SEC-02/03) : rejeter le body (400 `INVALID_REQUEST`) si le garde-fou lève,
plutôt que compter sur le seul strip Zod.

## 2. Champs multimodal/vision dès le contrat v1

Le backlog anticipait le risque « contrats trop riches livrés plus tard ». Le contrat v1
reste textuel (`content: string`) ; prévoir dès US-SEC-03/04 un champ optionnel
`contentParts` (texte/image) + `capabilities: ['vision']` côté adapter, pour ne pas
casser les adapters déjà écrits (risque listé §6 US-SEC-00).

## 3. Golden tests dès le pilote Anthropic (US-SEC-03)

Comparer `UnifiedStreamChunk` produits par l'ancien service front (mocké) et le nouvel
adapter sur les mêmes fixtures, provider par provider — évite la régression silencieuse
lift & shift (risque listé US-SEC-04).

## 4. `usage` au contrat v1 = métrique Bos prête

Le chunk `usage` (tokensIn/tokensOut) est déjà dans le contrat : US-SEC-09 n'aura qu'à
persister, sans toucher au flux. Ne pas ajouter `cost` côté contrat (décision fournisseur,
calculable côté métrique).

## 5. Registre : prévoir `list()` et versionnage des capabilities

`LLMProviderRegistry` n'expose que `get()` aujourd'hui. Pour `/credentials/status` et le
futur catalogue `/models` (J9-LLM), ajouter `list(): ILLMProviderAdapter[]` dès US-SEC-03
plutôt que de casser l'interface plus tard.

## 6. Environnement : `npm ci` exige npm ≥ 11 (Node 24)

Sous Node 22/npm 10, `npm ci` juge le lockfile incomplet (faux positif). Les gates
(`ci:node25:runtime`) épinglent de toute façon Node 24.22.1 — documenté dans le handoff
US-SEC-01, aucune action repo requise.
