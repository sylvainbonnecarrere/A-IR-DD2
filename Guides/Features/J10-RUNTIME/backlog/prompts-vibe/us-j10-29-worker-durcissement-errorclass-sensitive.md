# Prompt Vibe — US-J10-29 : durcissement du worker J10 — errorClass hors enum + faux positifs « sensitive data » (insight-39)

> **PRÊT — lancer depuis le dernier `origin/main`** (G2-05 livrée en squash `d09b31b`, PR #162 fermée ; Gate 2 : G2-01…G2-05 livrées, verdict @09 en attente sur la preuve < 60 s).
> **Source (contrat)** : `insight/insight-39-ezim-g2-05-preuve-gate2.md` §Anomalies — deux bugs runtime J10 **vérifiés en revue**, hors scope G2-05, à corriger ici :
> 1. **`step:failed` persiste `errorClass: 'provider'`/`'tool'` hors enum du contrat** — `backend/src/services/j10/GenericWorkflowWorker.ts:638` : `errorClass: errorClass as never`. L'enum contrat `runEventErrorClassSchema = z.enum(['protocol','budget','timeout','worker_lost','security','unknown'])` (`workflowRun.contract.ts:380`) ne connaît pas `provider`/`tool` → `Invalid WorkflowRunEvent` zod à l'exécution → **tout run en erreur LLM du worker échoue au lieu de passer proprement en `failed`**.
> 2. **Faux positifs « sensitive data »** : le scan haute entropie (`looksLikeHighEntropySecret`, ≥ 32 car., ≥ 4.5 bits/car., classes mixtes — `workflowRun.contract.ts:346-360`) peut rejeter des **messages d'erreur système longs** → `appendRunEvent` throw → la transition du run en `failed` est bloquée.
> Agents : **`@03-backend`** (lead) + **`@15-architecte-bdd-j10`** + **`@08-testeur-e2e`** + **`@10-revue-securite`** (le scan sensitive data est une feature de sécurité — ne pas l'affaiblir aveuglément).
> Arbitrage `@09`. Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/j10-29-worker-hardening-<suffix>`, CI verte au head, ≥1 insight, DoD §8. Contrats additifs uniquement (pas de default zod — hash stable).

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/j10-29-worker-hardening-<suffix> origin/main`.
2. Lire insight-39 §Anomalies et vérifier au head réel : `GenericWorkflowWorker.ts:630-650` (step:failed), `:392-398` (run:failed avec mapping `JOB_ERROR_CLASS_BY_TURN_ERROR`), `workflowRun.contract.ts:340-390` (scan entropie + enum errorClass), `workflowRuntimeStore.appendRunEvent` (validation zod + rejet « sensitive data »), les builders de tests (`buildRunEventForTest`, insight-37).

## 1. Fix 1 — errorClass toujours dans l'enum

1. Supprimer le cast `as never` : mapper **toutes** les classes d'erreur de tour (`provider`, `tool`, …) via un mapping unique partagé avec `run:failed` (étendre `JOB_ERROR_CLASS_BY_TURN_ERROR` si besoin) vers l'enum du contrat — ou étendre l'enum **additivement** (`provider`/`tool` ajoutés à `runEventErrorClassSchema`) si @09 préfère préserver la sémantique. Par défaut : mapper vers l'enum existant (moins de surface).
2. Garde-fou : `appendRunEvent` ne doit JAMAIS throw sur un event interne valide — valider AVANT persistance et fallback `unknown` + log structuré (jamais de run bloqué en `running` à cause d'un event).
3. Tests : run avec erreur LLM provider/tool → event `step:failed`/`run:failed` persisté avec errorClass **dans l'enum**, run passe `failed` (pas d'exception), non-régression US-J10-10/J10-19.

## 2. Fix 2 — scan sensitive data robuste sur les messages système

1. Le scan `looksLikeHighEntropySecret` reste pour les **champs sensibles** (clés API, tokens) — ne pas l'affaiblir globalement. Cible : les **messages d'erreur système** (`message`/`reason` des events) doivent passer par un chemin qui ne bloque pas la transition : soit exclure `message`/`reason` du scan quand ils viennent du runtime (champ interne marqué), soit plafonner/pré-tronquer les messages système avant scan avec log.
2. Choix par défaut recommandé : le scan s'applique aux payloads utilisateur/secret ; les messages d'erreur runtime sont tronqués à une borne sûre (ex. 2000 car.) + hashés en log, JAMAIS rejetés. Documenter la règle.
3. Tests : message d'erreur système long (> 32 car., haute entropie, ex. stack trace longue) → event accepté, run passe `failed` ; un vrai secret (ex. `sk-...` 48 car.) dans un champ sensible → toujours rejeté (non-régression sécurité US-SEC).

## 3. Tests obligatoires + livraison

- Routes/store : events avec errorClass mappé ; faux positif entropie sur message système ; vrai secret toujours rejeté ; run failed propre de bout en bout (worker simulé ou job).
- E2E : scénario « faux provider LLM en 500 → run `failed` avec event lisible, transition OK » (réutiliser le hook `J10_E2E_FAKE_LLM_BASE_URL` « protocole »).
- insight-39 marqué « anomalies soldées par US-J10-29 (PR #N) » ; ≥1 insight ; README prompts + §10 ; TODO mis à jour.
- PR ready au 1er push, CI verte au head.

## 4. Hors scope

- Tout changement de sémantique des statuts de run ; affaiblissement global du scan secrets ; Gate 3 (staging) ; US-SEC CSP/Monaco ; flaky semi-E2E minimize-restore (piste séparée : settleBox/retry du drag, voir TODO) ; Gates 3-5.
