# Prompt Vibe — Handoff : verdict E5 @09 → ouverture J11-MEDIAS

> **À lancer APRÈS** merge de la PR US-J10-E08 (replay global WF-01…WF-13) et
> **verdict @09 E5** sur `US-AGENTS/GATE-JALON-5-VALIDATION.md`.
> Agent suivant : @09 (verdict) puis lead J11-MEDIAS (@13/@18 selon domaine).

## État des livrables E08 (référence)

- Spec replay : `tests/fonctionnels/EZIM.Jalon5.replay-global.e2e.spec.ts` — 13 tests
  nommés WF-01…WF-13, projet Playwright `chromium-wf-replay`, job CI
  `j10-e2e-wf-replay-global`.
- Table de couverture WF → test → spec détaillée → résultat CI :
  `US-AGENTS/GATE-JALON-5-VALIDATION.md` §2.
- Recommandations (risques, suites proposées, ordre avant J11) :
  `backlog/recommandations-jalon5-e08-replay.md`.
- Insight §10 : `insight/insight-50-e08-replay-global-wf.md`.

## Arbitrages en attente à solder AVANT ou PENDANT J11

| # | Point | Owner | Action attendue |
|---|---|---|---|
| **L (Jalon 3)** | Purge différée des snapshots `pre_restore`/`run` par le worker de clôture de run | @16 | Confirmer à l'implémentation Jalon 3 suite |
| **Annexe A (Jalon 4)** | `GET /runs/:runId` ne doit JAMAIS exposer `machineSnapshot.transcript` brut — correctif lecture en PR séparée | @03 | Trancher le séquencement, ouvrir la PR correctif |
| **Revue @02** | Amendement plafonds A1-A4 du contrat zero-secret (`CONTRAT-ZERO-SECRET-APERCU-IO.md` §1) | @02 | Revue gouvernance §5 du contrat |
| Hors scope non soldés | Sécurité L1–L4 / H6 web_fetch, COM backend/MCP, Gate 3 ops | @02/@03/@09 | Ne pas les ouvrir dans J11 sans arbitrage explicite |

## Mission J11-MEDIAS (après verdict @09 E5)

- Lire `Guides/Features/J11-MEDIAS/backlog/j11-backlog.md` et écrire le prompt
  d'US avant toute implémentation.
- Règles communes J10 : branche `vibe/<slug>-<hash>` depuis main, PR
  **ready-for-review dès le 1er push**, CI verte au head, ≥1 insight §10,
  i18n 6 locales si nouveaux libellés, zero-secret intact, contrats additifs
  sans défaut zod cassant le hash.
- Non-régression obligatoire : job `j10-e2e-wf-replay-global` (WF-01…WF-13),
  Phase 3, Gate 1 Parcours, Gate 2 Preuve, semi-E2E anti-leak, tests backend
  zero-secret bloquants.
- Fin de livraison : fichier de recommandations + insights §10 + prompt de
  handoff pour l'agent suivant (avec état des arbitrages).
