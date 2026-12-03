# Insight 17 — US-J9-10 : migration des écrans depuis le catalogue (pièges rencontrés)

Date : 2026-12-03 · Branche : `feat/j9-llm-10` · Auteur : `06-frontend` (lead) + `09-architecte-applicatif`

## §1 — Prop `localLLMProfiles = []` par défaut = boucle infinie en test

Un composant qui reçoit `localLLMProfiles` non passé par le parent prend un **nouveau tableau `[]` à chaque rendu** ; si ce tableau est dans les deps d'un `useEffect` qui `setState`, boucle infinie (OOM Jest). Préexistant, mais déclenché en écrivant un nouveau test sans passer la prop. Règle : toujours passer une référence module-stable (`EMPTY_LOCAL_LLM_PROFILES`) dans les tests et les valeurs par défaut de props.

## §2 — Catalogue async vs initialisation synchrone des `useState`

`getAvailableModels()` / capacités du modèle sont lus dans des initialiseurs `useState` au mount : à ce moment le catalogue (`GET /api/llm/models`) n'est pas encore chargé → modèle vide, capacités = `[Chat]` seul → onglet « fonctions » masqué (il dépend de `FunctionCalling`). Correctifs : (a) repli sur les capacités activées de la config provider quand le descripteur est indisponible ; (b) `useEffect` qui pose le premier modèle du catalogue + ses capacités dès le chargement pour un nouvel agent cloud.

## §3 — Capacités affichables ≠ capacités du descripteur

`LLMNativeFunctionsPanel` ne rend que les entrées du `CATALOG` natif (`llmNativeFunctionCatalog.ts`) : `OCR`, `Reasoning`, `Structured Outputs`, `Cache Optimization` (issus du mapping descripteur) ne sont **pas** des fonctions provider cochables. Ne pas écrire de tests qui les cherchent comme checkbox ; le mapping descripteur→`LLMCapability` reste valable pour le stockage, l'affichage natif est filtré par le catalogue de fonctions.

## §4 — `Response` indisponible en jsdom

Les mocks `global.fetch` des tests doivent renvoyer un **objet simple** `{ ok, status, json: async () => … }`, pas `new Response(...)` (absent de l'environnement jsdom de Jest).

## §5 — Cache module du catalogue (`useModelCatalog`)

Le cache TTL 6 h est **module-level** : il persiste entre les tests d'un même fichier Jest. Ne pas écrire de test dépendant d'un catalogue « non chargé » après qu'un test précédent l'a mocké.
