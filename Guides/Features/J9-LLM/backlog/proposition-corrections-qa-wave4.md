# Proposition — corrections QA vague 4 (2026-12-07) + développement des insights — **VALIDÉE 2026-12-07**

Source : `Guides/Features/J9-LLM/erreurs/2026-12-07-j9-QA-wave.md` (3 blocs) + insights
`insight-20-*`, `insight-21`. Main de référence : `06fc2a1` (PR #97 mergée : session longue OK
confirmé par la QA).

---

## Bloc QA 1 — LLM désactivé → cohérence prototype / instance / exécution

**Constat QA** : désactiver un LLM après création de prototypes/instances → un AUTRE LLM est
affiché par défaut dans les formulaires (incohérent).

**Comportement attendu (QA)** :
- Prototype : griser le prototype, empêcher modification ET instanciation.
- Instance : griser les cases LLM et modèle, avec l'indication « l'API du LLM n'est plus renseignée ».
- Chat sur une instance dont le LLM est désactivé/sans clé : toast « La clé API d'utilisation de
  ce LLM n'est plus renseignée ».

**Proposition US-J9-21 — « Provider désactivé : verrouillage cohérent »** (front + backend)
- Front : `AgentFormModal` (prototype grisé + badge explicatif + bouton désactivé),
  `AgentConfigurationModal` (selects LLM/modèle disabled + hint), `V2AgentNode`/chat → toast i18n
  au lieu d'un envoi.
- Backend : au lancement d'un run sur instance dont le provider est `enabled:false` ou sans clé
  vault → erreur métier dédiée (ex. `LLM_NOT_CONFIGURED`, 422) avec message FR, jamais 500 ;
  test de contrat.
- **QA testable : OUI** — scénarios : désactiver Anthropic avec prototype/instances existants →
  prototype grisé non modifiable/non instanciable ; instance : selects grisés + hint ; chat → toast
  exact ; run API → 422 `LLM_NOT_CONFIGURED` ; réactiver → tout redevient actif.

## Bloc QA 2 — Design : modales prototype trop petites

**Proposition US-J9-22 — « Modales prototype : gabarit élargi »** (front only)
- `AgentFormModal` (création/édition) : `max-w` élargi + hauteur min confortable, conforme charte
  `APP_DESIGN.md` §7 (modale sobre néon). Aucun changement de logique.
- Inclut le micro-fix repéré en review de vague 4 : bouton « Relancer » désactivé quand le run
  n'est pas en échec (évite le 409 console).
- **QA testable : OUI** — visuel + scénarios : ouvrir création/édition prototype → modale large,
  scroll interne propre ; relancer un run `running` → bouton désactivé.

## Bloc QA 3 — Capabilities : enrichissement du registre + passe de robustesse

**Constat QA** : modèles « capacités non vérifiées » (Mistral, etc.), Voxtral absent, Grok sans
image/vidéo/X-search dans les descripteurs.

**Proposition US-J9-23 — « Registre curaté : enrichissement Mistral + xAI (Grok/Voxtral) »** (backend registre + descripteur)
- Nouvelles entrées/vérification contre les docs officielles (liens QA fournis) :
  Mistral (`mistral-large-latest`, `mistral-medium`, `codestral`, **Voxtral** `voxtral-small-latest`
  avec `audio:true` + `voiceInput:true`), xAI (**grok-4** : `imageGeneration`/`imageModification`
  via l'API images xAI, `videoGeneration`, recherche X native → `webSearchTool`/grounding),
  `verifiedAt` bumpé, `provenance:'curated'`.
- Front : aucun `if provider` — les descripteurs alimentent selects/caps/boutons existants
  (US-J9-13/14/15). Rappel décision Q2 : médias natifs (image/vidéo) restent **masqués en cloud
  proxied** en J9 (spec J10 dans `capabilities-specifiques.md`) ; `voiceInput`/Voxtral → listé
  dans `capabilities-specifiques.md` (bouton micro = J10), le descripteur l'expose déjà.
- **QA testable : OUI** — Voxtral présent dans la liste modèles Mistral, badge « non vérifiées »
  disparu sur les entrées curatées ; Grok affiche ses capabilities image/vidéo/X-search dans
  prototype + instance ; en local (non proxied) les boutons média apparaissent.

**Proposition US-J9-24 — « Passe robustesse capabilities : matrice + gate de parité »** (développement de `insight-20` §1, accepté en proposition)
- Gate CI de **parité back/front** sur la table descripteur→`LLMCapability` (miroir du gate
  `model-descriptor-mirror`) : le backfill (US-J9-17) et le resolver front (US-J9-14) doivent
  dériver exactement les mêmes capabilities.
- Matrice de tests E2E ciblés provider × capability (affichage formulaire, bouton canvas,
  panel) + exécution bouchonnée.
- **QA testable : PARTIEL** (tests auto oui ; la revue visuelle des panneaux reste manuelle).

## Séquencement proposé

| Ordre | US | Parallélisme | Fichiers clés |
|---|---|---|---|
| 1 | US-J9-21 (provider désactivé) + US-J9-23 (registre) | **∥** (front modales vs backend registre, disjoints) | AgentFormModal/AgentConfigurationModal/routes run vs modelRegistry.curated |
| 2 | US-J9-22 (design modales) | après 21 (mêmes modales) | AgentFormModal |
| 3 | US-J9-24 (matrice + gate parité) | après 23 | scripts/ci + tests |

## Insights — décision proposée

- `insight-20` backfill §1 (drift miroir mapping) → **ACCEPTÉ**, développé en US-J9-24 (gate parité).
- `insight-21` (règle revue renommage anti-taint CodeQL) → déjà en vigueur (process revue), pas d'US.
- `insight-19` (livraison PR+CI+insight) → déjà intégré aux prompts, pas d'US.
- **Nouvelle proposition (insight-22 à déposer si accepté)** : le registre curaté est la source
  de vérité des capabilities — ajouter un test CI « toute entrée `curated` a `verifiedAt` +
  doc provider référencée », pour éviter qu'une doc provider évolue sans que le registre suive
  (cas Mistral/Grok de cette vague).

## Décisions du responsable (2026-12-07) — VALIDÉES

1. **Q1 (Voxtral / bouton micro)** → reporté J10, **spec préparée** dans `capabilities-specifiques.md`
   (2026-12-07) : en J9, Voxtral listé + descripteur `voiceInput:true` exposé, bouton non rendu.
2. **Q2 (médias natifs Grok en cloud proxied)** → confirme Q2 : masqués en J9, **spec J10 préparée**
   (canal média BFF + mapping xAI). La QA teste la présence des caps dans les formulaires.
3. **Q3 (matrice US-J9-24)** → échantillon représentatif maintenant (Mistral, Grok, Gemini,
   Anthropic, Bedrock + 1 local) ; matrice complète 11 providers affûtée en J10.
4. **Insights approuvés** : insight-20 §1 → US-J9-24 (gate parité) ; insight-22 déposé
   (fraîcheur `verifiedAt` du registre curaté → test CI en US-J9-24).

---
*Découpée en US-J9-21…24 + prompts Vibe (`us-j9-21…24.prompt.md`), chaque US avec flag QA-testable.*
