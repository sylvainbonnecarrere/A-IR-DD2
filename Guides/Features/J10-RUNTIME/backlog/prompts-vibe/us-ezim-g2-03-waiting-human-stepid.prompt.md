# Prompt Vibe — US-EZIM-G2-03 : `waiting_human` utilisable par `stepId` dans la Supervision — Gate 2

> **PRÊT — lancer depuis le dernier `origin/main`** (G2-01 #156, G2-02 #157 mergées ; Gate 1 VALIDÉ).
> **Contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/GATES-2-5-CADRE.md` §GATE 2, US **G2-03** : rendre `waiting_human` utilisable selon `stepId` — formulaire de réponse humaine scopé au `stepId` dans la Supervision, soumission → reprise du run. Sortie : E2E — run `waiting_human` → réponse → run repris.
> **État actuel à vérifier au head** : l'API existe déjà — `POST /api/j10/runs/:runId/human-input` (US-J10-10, `backend/src/routes/j10Runs.routes.ts` ~:478) : body `AgentHumanInputSchema` = `{ decision: 'approve'|'reject', toolCallId?, input? (max 4000) }` (`workflowRun.contract.ts` ~:400), transition `waiting_human→running`, 409 `RUN_NOT_WAITING_HUMAN`, event `run:human_input` avec `stepId`/`nodeId` optionnels (~:475). Côté trace : `GET /api/j10/runs/:runId/trace` expose les events (dont `run:waiting_human` avec `stepId`). Côté UI, le panneau de décision existe sur l'**overlay live du nœud canvas** (`components/workflow/RuntimeNodeOverlay.tsx`, US-J10-10) — PAS dans le panneau **Supervision** (`J10RunSupervisionPanel`, G2-01 #156). Le gap G2-03 = la Supervision.
> Agents : **`@18-canvas-supervision-ui`** (lead) + **`@03-backend`** (si lecture trace à enrichir) + **`@08-testeur-e2e`** + **`@15-architecte-bdd-j10`** (contrat additif). Arbitrage `@09`.
> Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/g2-03-waiting-human-<suffix>`, 6 locales, CI verte au head, ≥1 insight, DoD §8. Testids stables ; pas d'overlay absolu (insight-29 A2 — section dans le flux du panneau Supervision) ; readOnly : la réponse humaine est une **action de run** → disponible en Supervision d'un run actif (c'est le cas d'usage), PAS sur un run terminal (historique = lecture seule).

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/g2-03-waiting-human-<suffix> origin/main`.
2. Lire le cadre Gate 2 (G2-03) et vérifier au head réel les fichiers ci-dessus, notamment : events `run:waiting_human` (payload + `stepId`/`nodeId`), `GET /runs/:runId/trace` (events exposés ?), `J10RunSupervisionPanel.tsx` (structure, où poser la section), `services/j10RuntimeService.ts` `humanInput` (~:644-653), `RuntimeNodeOverlay.tsx` (panneau de décision existant à factoriser/réutiliser).

## 1. Lecture : lister les étapes en attente d'un run (depuis la trace)

1. Depuis `GET /api/j10/runs/:runId/trace` (ou endpoint dédié additif si plus propre), extraire les étapes en attente : events `run:waiting_human` non encore résolues (pas d'event `run:human_input` avec même `stepId`/`toolCallId` ultérieur) → liste `{ stepId, nodeId?, toolCallId?, occurredAt }`.
2. Contrat de lecture additif (champs optionnels, pas de default zod — hash stable) : ex. `GET /runs/:runId/trace` enrichi d'un champ `pendingHumanSteps[]` ou route dédiée `GET /runs/:runId/pending-human`. Whitelist sérialisée, jamais de secret.

## 2. Écriture : réponse scopée au stepId

1. Réutiliser `POST /api/j10/runs/:runId/human-input` (US-J10-10). Si besoin, étendre **additivement** le body avec `stepId?` (le schéma event le porte déjà) pour tracer la décision sur la bonne étape — 409 si le stepId ne correspond à aucune attente.
2. UI dans `J10RunSupervisionPanel` (section repliable dans le flux) : quand le run est `waiting_human`, bloc « Attente humaine » listant chaque `stepId` en attente (nœud, question/demande si présente dans le payload, date) + formulaire approve/reject + input texte (max 4000, compteur) par étape, `data-testid="j10-human-step-<stepId>"`, bouton `j10-human-respond-<stepId>` → `humanInput` → toast + le run repasse `running` (poll API).
3. Non-régression : le panneau overlay canvas (US-J10-10) continue de fonctionner ; factoriser le composant de décision si simple, sinon dupliquer minimale.
4. i18n ×6.

## 3. Tests obligatoires

- Routes/lecture : `pendingHumanSteps` correct (waiting_human présent/absent/résolu), 403/404 ownership, whitelist (pas de secret).
- Contrat : `stepId` additif validé (400 si > 160), body strict inchangé sinon.
- Composant : bloc affiché quand waiting_human, par stepId ; soumission → appel API + état running ; absent sur run terminal.
- E2E : scénario « run avec nœud demandant validation → `waiting_human` visible en Supervision avec le stepId → réponse approve via UI → run repasse `running` puis terminal » (faux provider « protocole » si le parcours passe par un vrai run, ou seed event + UI) ; non-régression `j10-e2e-gate1-parcours`, Phase 3, US-J10-10 tests.

## 4. Documents et livraison

1. `GATES-2-5-CADRE.md` : G2-03 cochée livrée (PR #N) ; ≥1 insight ; README prompts + §10 côté revue.
2. PR ready au 1er push, CI verte au head avant merge.

## 5. Hors scope

- G2-01/G2-02 (livrées), G2-04, G2-05 ; US-J10-28 (livrée) ; modification du worker (la reprise waiting_human→running existe, US-J10-10) ; US-SEC ; Gates 3-5 ; pagination audit (insight-28 prop 1, US dédiée) ; image Docker CI.
