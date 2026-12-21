# GATES-2-5-CADRE — Cadre contraint des gates futurs (pas d'US exécutables tant que Gate 1 non validé)

Règle (backlog EZIM §2.5) : **aucun lot N+1 n'est détaillé en US tant que le gate N n'est pas prouvé.**
Ce fichier ne publie que objectifs contraints, critères d'entrée/sortie, responsables prévus et risques.
Source : `../backlog/j10-backlog-consolidation.md` §GATE 2…5 + `../audit-livraison/AUDIT-E-...md` §8.

## GATE 2 — Supervision fidèle (détail interdit tant que G1 non validé)

- **Responsables prévus** : 18 + 15 + 16 + 07 + 08.
- **Objectifs contraints** : rendre réellement la release exacte du run sélectionné ; afficher entrées, sorties, artefacts
  (`ArtifactRef`, G1-06), coût/tokens, durée et erreur par nœud ; distinguer release active et release historique ;
  rejouer à l'identique depuis la Supervision ; rendre `waiting_human` utilisable selon `stepId` ; transformer la page
  Gestion en poste de pilotage sans confondre sélection et activation ; pinned/injected/breakpoint nœud (déférés ici).
- **Entrée** : Gate 1 VALIDÉ. **Sortie** : identifier en **moins d'une minute** le workflow, la release, le trigger,
  le nœud et l'erreur d'un run historique (preuve filmée + E2E).
- **Risques** : 2e source de vérité (interdit) ; logique runtime dans `V2AgentNode` (interdit) ; payloads complets dans les logs (interdit).

## GATE 3 — Exploitabilité représentative (détail interdit tant que G2 non validé)

- **Responsables prévus** : 16 + 17 + 04 + 02/10 + 08.
- **Objectifs contraints** : worker dédié ; egress staging installé et contrôlé (`gateway-egress-setup.sh` **puis** `--check`,
  deux commandes séparées) ; **isolation egress stricte par run** (insight-16) ; credential Vault réel ; crash/restart worker ;
  concurrence bornée et recovery ; métriques/alertes consommables ; rétention et sauvegarde ; freshness snapshot < 15 min ;
  MongoDB supporté ; test de charge reproductible ; **cookie HttpOnly, CSP enforce, refus `apiKey` legacy avant exposition publique**.
- **Entrée** : Gates 1–2 validés. **Sortie** : un run CRON réel sur staging survit au redémarrage du worker, respecte
  l'egress et reste observable (logs + captures + rapport opérateur).
- **Risques** : secrets en clair ; fenêtres de maintenance egress ; rollback `--remove` à tester avant.

## GATE 4 — Capacités extensibles (détail interdit tant que G3 non validé)

- **Responsables prévus** : 09 + 15 + 16 + 01 + 02.
- **Objectifs contraints** : registre de capacités (définition/version/instance/permission/credential/point d'exécution),
  ports typés, relations data/control/trigger/capability explicites, adaptateurs tool/function/MCP/connector/trigger/media
  processor. Une nouvelle capacité s'ajoute **sans branche spécifique dans le coordinateur**.
- **Entrée** : Gates 1–3 validés. **Sortie** : démo + tests d'un nouveau type de capacité enregistré/validé/exécuté/supervisé.
- **Risques** : ne pas confondre capacité exécutable et instructions (skills) ; contrat Connection/Credential avant Nango ;
  sandbox du serveur MCP avant adoption ; cycles interdits (DAG — boucle = sémantique explicite + ADR).

## GATE 5 — J11-MEDIA redimensionné (détail interdit tant que Gates 1–3 non validés)

- **Travaux autorisés en parallèle** (s'ils ne modifient pas le parcours) : contrats d'artefacts (G1-06), hashes, TTL,
  références immuables, publication minimale dans le catalogue, stockage isolé.
- **Différés** : boutons médias sur les nœuds ; montage/preview riche ; transformations binaires lourdes ; stockage cloud avancé.
- **Entrée** : Gates 1–3 validés. **Sortie** : un artefact binaire de run est référencé par `ArtifactRef`, stocké avec TTL,
  prévisualisé et rejoué (E2E + rapport).
- **Risques** : quotas/taille de stockage ; intégrité (hash à la lecture) ; path escape ; zero-secret (pas d'URL signée longue durée côté navigateur).

## Hors route critique (rappel)

Migration React Flow 11→12 (lot dédié après Gate 1) · Firecracker (tant que le gateway Docker répond aux contraintes) ·
Mongoose 9 + majors Jest/ESLint (jalon infra séparé) · Nango/OAuth/MCP global (après Gate 4).

---

# Cadrage en US exécutables — débloqué le 2026-12-18 (Gate 1 VALIDÉ, `b65d6d7`)

Règle maintenue : on ne détaille le gate N+1 qu'une fois le gate N prouvé. **Gate 2 est donc cadrable maintenant** ; Gates 3-5 restent en objectifs contraints ci-dessus.

## GATE 2 — Supervision fidèle : découpage en US

| US | Titre | Contenu | Lead | Entrée/Sortie |
|---|---|---|---|---|
| **G2-01** ✅ livrée PR #156 `0e884b7` | Run historique fidèle : release exacte + I/O par nœud | Depuis `WorkflowRun.releaseId`, afficher la release figée (hash) du run sélectionné ; par nœud : entrées, sorties, artefacts (`ArtifactRef` G1-06), coût/tokens, durée, erreur — lu depuis `GET /api/j10/runs/:runId/trace` (events/transcript existants) ; badge « release active » vs « release historique » | `@18` + `@15` + `@08` | Sortie : E2E + composant — un run historique montre sa release exacte et le détail par nœud |
| **G2-02** ✅ livrée PR #157 `a4e9f3d` | Rejouer à l'identique depuis la Supervision | Bouton « Rejouer à l'identique » sur un run historique = nouveau run depuis le **snapshot de la release** (jamais le brouillon) ; idempotencyKey tracée ; contrat additif | `@15` + `@03` + `@08` | Sortie : 201 avec `releaseId` = release du run rejoué ; preuve E2E |
| **G2-03** ✅ livrée PR #160 | `waiting_human` utilisable par `stepId` | Dans la Supervision d'un run en attente, formulaire de réponse humaine scopé au `stepId` (contrat existant), soumission → reprise du run | `@03` + `@18` + `@08` | Sortie : E2E — run `waiting_human` → réponse → run repris |
| **G2-04** ✅ livrée PR #161 | Page Gestion = poste de pilotage (sélection ≠ activation) | Rendre explicite dans l'UI : `Workflow.isActive` = sélection, `WorkflowDeployment.status` = automatisation ; kill switch bien libellé (« Arrêt d'urgence », #150) ; aucun kill switch implicite | `@07` + `@18` | Sortie : revue UX + tests composants |
| **G2-05** ✅ livrée PR #162 | Preuve de sortie Gate 2 | Film/E2E : identifier en **< 1 min** workflow, release, trigger, nœud et erreur d'un run historique | `@08` | Sortie : spec E2E + vidéo ; verdict Gate 2 = @09 |

**Reportés hors Gate 2** (comme prévu) : pinned/injected/breakpoint nœud.
**Interdits** (rappel) : 2e source de vérité ; logique runtime dans `V2AgentNode` ; payloads complets dans les logs.

### Livraisons

- **G2-01 ✅ livrée : PR #156** (branche `vibe/g2-01-supervision-39c389`) :
  - Backend : `GET /api/j10/runs/:runId` expose `release` figée (hash + snapshot whitelisté,
    `webhookSecretRef`/`vault://` retirés) ; `release: null` explicite pour run interactif.
    `GET /api/j10/runs/:runId/trace` agrège `nodes[]` par nœud (statut, durée, tokens/coût, erreur).
  - Front : `J10RunSupervisionPanel` — badge « release active » vs « release <hash> (historique) »
    vs « brouillon », section « Détail par nœud » repliable dans le flux (règle A2),
    artefacts `ArtifactRef` par nœud. i18n ×6.
  - Insight : `insight-31-ezim-g2-01-supervision-run-historique.md`.
  - Tests : routes backend (`j10-g2-01-supervision.routes.test.ts`) + composant
    (`J10RunSupervisionPanel.test.tsx`, 6 tests). E2E Gate 2 reporté à G2-05.
  - **Correctif infra CI inclus** : `playwright.j10e2e.config.ts` respectait pas
    `MONGODB_URI`/`J10_STORAGE_ROOT` de la CI (URI avec credentials hardcodés + chemin
    Windows) → E2E en échec pré-existant sur main. Fix : priorité env CI > défaut local,
    suppression du mot de passe hardcodé. Insight-32. `J10 E2E Gate 1 Parcours` ✅ pass.
    Phase 3 : échecs fonctionnels restants (images Docker Python, expectations specs) — hors scope.
- **G2-02 ✅ livrée** (branche `vibe/g2-02-replay-identique-39c389`) :
  - Backend : `POST /api/j10/runs/:runId/replay` — run autonome (releaseId) → 201 avec
    `releaseId` identique + `replayOf`, SANS `draftSnapshot` (le worker résout la release
    via `releaseId`) ; release indisponible → 409 `RELEASE_NOT_FOUND` (jamais de repli
    silencieux sur le brouillon) ; run interactif → comportement US-J10-06 inchangé.
  - Front : bouton « Rejouer à l'identique » dans `J10RunSupervisionPanel` sur run
    historique (release non active) → `replayRun` → toast + badge « rejoué de <runId> ».
  - i18n ×6 (clés `supervisionReplay*`). Insight-33.
- **G2-03 ✅ livrée** (branche `vibe/g2-03-waiting-human-39c389`) :
  - Backend : `GET /api/j10/runs/:runId/trace` enrichi de `pendingHumanSteps[]`
    (events `run:waiting_human` non résolus) ; `POST /api/j10/runs/:runId/human-input`
    accepte `stepId?` additif (409 `STEP_NOT_WAITING_HUMAN` si inconnu, persisté dans
    l'event + job de reprise).
  - Front : section repliable « Attente humaine » dans `J10RunSupervisionPanel` —
    formulaire par stepId (textarea + Approuver/Rejeter), testids `j10-human-*`.
  - i18n ×6 (clés `human*`). Insight-37.
  - Tests : routes backend (`j10-g2-03-waiting-human.routes.test.ts`) + composant
    (`J10RunSupervisionPanel.test.tsx`, 7 tests G2-03).
- **G2-04 ✅ livrée PR #161** (branche `vibe/g2-04-pilotage-39c389`) :
  - Front : composant `WorkflowPilotageControls` dans `WorkflowCard` (page Gestion) —
    badge « automatisation » DISTINCT de la sélection : statut + hash release courte +
    kill switch « Arrêt d'urgence » (#150) ; actions Activer/Désactiver + arrêt d'urgence
    on/clear (raison obligatoire). Jamais de kill switch implicite.
  - i18n ×6 (clés `j10_pilotage_*`). Insight-38.
  - Tests : composant `WorkflowPilotageControls.test.tsx` (12 tests). Non-régression
    front 58 suites / 297 tests verts.
- **G2-05 ✅ livrée PR #162** (branche `vibe/g2-05-preuve-gate2-39c389`) :
  - E2E : spec `EZIM.Gate2.preuve.e2e.spec.ts` (projet `chromium-gate2-preuve`,
    job CI `j10-e2e-gate2-preuve`, `video: 'on'`, artefacts `j10-gate2-preuve-artifacts`)
    — identifier en **< 60 s** (timer asserté) workflow + release (hash) + trigger
    (triggerKey) + nœud en erreur + message, 100 % UI.
  - Run en échec déterministe : faux provider LLM en 500 sur model `fake-fail-model`
    (erreur connue `E2E_GATE2_SIMULATED_ERROR`, propagée lisiblement par le hook).
  - Correctif UX mineur (§2) : triggerKey affiché dans l'item historique
    (`j10-run-history-trigger-<runId>`). Insight-39. Verdict Gate 2 proposé à @09.

## Hors Gate 2 mais débloqués en parallèle (ne touchent pas le parcours Gate 1)

- **US-J10-27** — migration « orphaned » des instances legacy sans prototype (insight-30 A4) : migration idempotente additive + nœuds orphelins affichés cassés, puis `required` Mongoose après migration explicite. Prompt : `backlog/prompts-vibe/us-j10-27-migration-orphaned.prompt.md`.
- Preuve staging Gate 3 (ops, hors Vibe) : egress deux commandes, vrai provider + Vault réel, QA L3.
