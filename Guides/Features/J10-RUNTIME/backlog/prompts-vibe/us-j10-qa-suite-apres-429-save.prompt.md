# Prompt Vibe — Handoff : suite US-QA (429 + bouton S) → points TODO restants

> **À lancer APRÈS** merge de la PR #193 (US-QA : read-limiter 300/min + synchro bouton S).
> Agents : @06/@18 (front) + @03 (backend) + @02 (revue posture) + @09 (verdict).

## État des livrables US-QA (référence)

- **Partie A** : `j10RunsReadRateLimiter` (~300/min, env `J10_RUNS_READ_RATE_LIMIT_PER_MIN`) sur les 14 routes GET des 7 routeurs j10 ; mutations 60/min inchangées. Tests : `backend/src/__tests__/j10-runs-read-ratelimit.test.ts` (9 tests).
- **Partie B** : synchro live du mode sauvegarde — `useSaveMode` propage la pref à `useWorkflowSaveStore` (7 sites), monté dans `useWorkflowSave`. Tests : `components/workflow/__tests__/WorkflowSaveButton.sync.test.tsx` (4 tests).
- Insight §10 : `insight-52-qa-429-save-mode.md` ; recommandations : `backlog/recommandations-qa-429-save-2026-12-30.md`.

## Points TODO restants (ordre @09)

1. **Revue @02-sécurité de la PR #193** (commentaire demandé) : posture rate limiting — 300/min lecture sûr (idempotent, ownership inchangé). Revue @09 avant verdict (CI head + diff + insight-52).
2. **Suivi @02/#191 (avec @03, avant J11)** : amendement contrat zero-secret §1 (troncature byte-exacte OU reclassement du plafond 16 Ko) + traçage `perEntryBytes` (4 Ko/I/O défini mais jamais appliqué dans `zeroSecretSerializer.service.ts`) — voir entrée « Suivi immédiat » dans `Guides/TODO/J10-RUNTIME-reste-a-faire.md`.
3. **L1–L4 + H6 avec @02** (bloquent COM backend/MCP, condition §4.3 non négociable).
4. **Use-cases triggers PM/QA** (externe owner) → seul bloqueur restant de **J11-MEDIAS** (verdict E5 acté #188). Pas d'ouverture J11 avant.
5. **Arbitrage L** (@16) : purge différée snapshots `run` par worker de clôture.
6. **Dette infra / ops Gate 3 / P4 captures** : voir la priorisation complète dans `Guides/TODO/J10-RUNTIME-reste-a-faire.md` (points 7 à 10).

## Règles communes

Branche `vibe/<slug>-<hash>` depuis main, PR **ready-for-review dès le 1er push**, CI verte au head, prettier + Hygiene 0 warning, `tsc --noEmit` front+backend, locks non touchés, ≥1 insight §10 + ligne backlog, zero-secret absolu, contrats additifs (optionnel sans défaut zod). Fin de livraison : recommandations + insight §10 + prompt de handoff + lignes backlog/README/TODO.
