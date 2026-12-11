# QA 2026-12-11 — Relevé sur main (J10 en cours) : modèles LLM invisibles + 2 anomalies modale instance

## Symptômes remontés par la QA (2026-12-11, main `85e8816`)

1. **Modèles LLM invisibles dans les formulaires prototype et agent, sans aucune erreur console.**
2. Modale de configuration d'instance : choix d'un modèle vérifié → message « configuration ajustée
   pour le modèle … » + boutons **« accepter » / « corriger »** — cliquer ne fait **rien** (no-op).
3. Toujours dans cette modale : les capacités d'un modèle cloud sélectionné apparaissent dans le
   bloc « capacités du modèle » de l'onglet Configuration mais **pas en miroir** dans l'onglet
   Fonctions (bloc « Fonctions provider/cloud »).

## Analyse & résolutions

### 1. Modèles invisibles — cause environnementale, confirmé par la QA

- Cause racine : déploiement trop rapide côté testeurs (`git pull` + restart back/front **sans
  `npm ci`**). Le `npm ci` sous npm 10 peut vider `node_modules` en cas d'échec (incident
  `J10-RUNTIME/erreurs/erreurs-j10-02.md`, corrigé `69bee5a`) → backend down au démarrage →
  repli silencieux volontaire du catalogue (`#103`, `fetchModelCatalog` renvoie un catalogue vide
  avec **zéro requête** quand pas de session ou `isBackendDown()`) → listes de modèles vides,
  aucune erreur console (comportement voulu, anti-401 parasitic).
- Preuve : doc dédié `2026-12-08-catalogue-modeles-vide-si-backend-down.md` ; la QA a re-testé
  avec `npm ci` avant restart → **capacités de nouveau présentes**. ✅ Résolu côté procédure
  (déploiement : `npm ci` root + backend avant restart).
- Leçon : un catalogue vide sans erreur = backend down ou pas de session, jamais un bug de
  rendu. Ne pas « corriger » le repli silencieux.

### 2. Boutons « accepter / corriger » no-op — CORRIGÉ (commit `fc55b4f`, US-J9-26)

- `NormalizationAdjustmentsBanner` : « corriger » faisait `setAdjustmentsAccepted(false)` sans
  effet visible. Câblé dans `AgentConfigurationModal.tsx` + `AgentFormModal.tsx` : la bannière
  reste visible + scroll/focus sur le formulaire LLM (`instance-llm-config-form` /
  `agent-form-llm-exec-section`) pour correction manuelle.
- Log : `j9-llm-backlog.md` §10 (2026-12-08, US-J9-26/27).

### 3. Miroir des capacités absent onglet Fonctions — CORRIGÉ (commit `fc55b4f`, US-J9-27)

- `LLMNativeFunctionsPanel.tsx` filtrait les capacités du descripteur par le CATALOG (12 entrées)
  → masquait ex. ExtendedThinking / PDF Support pourtant visibles dans l'onglet Configuration.
  Le panneau affiche désormais **toutes** les capacités disponibles du descripteur (union
  `availableCapabilities` + sélections, dédup) avec repli de libellé hors CATALOG
  (`describeNativeFunction`), badge `x/y` complet. Prop `availableCapabilities` câblée depuis le
  descripteur du modèle (`AgentConfigurationModal.tsx` → `FunctionsTab`).
- Tests : 3 nouveaux (`LLMNativeFunctionsPanel.mirror.test.tsx`), 231 tests PASS, tsc 0.

## À rejouer côté QA

- Modale instance : choisir un modèle vérifié → bannière d'ajustement → « corriger » scrolle et
  focusse le formulaire LLM ; « accepter » fait disparaître la bannière.
- Onglet Configuration vs onglet Fonctions : mêmes capacités cloud affichées en miroir dans les
  deux blocs pour un même modèle sélectionné.
- Après tout déploiement : `npm ci` (root + `backend/`) **avant** de redémarrer, sinon catalogue
  vide sans erreur = backend down (voir point 1).

## Leçon retenue

- Déploiement local : séquence immuable `git pull → npm ci (root) → npm --prefix backend ci →
  restart`. Le symptôme « liste vide sans erreur » est un diagnostic (backend down / invité), pas
  une régression UI.
