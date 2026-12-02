# SECURITE / insight — recommandations architecte (réserves tracées)

Réserves de la revue read-only `@10-securite-audit` (US-SEC-10, 2026-12-01) tracées ici avec
**owner + date**, conformément au gate §9 du backlog (0 CRITIQUE/HIGH ouvert ; les MEDIUM/LOW
restent ouverts mais tracés). Source : revue `@10-securite-audit` US-SEC-10, consolidée dans
`synthese-insights.md` (décision au §10 du backlog).

| Sévérité | Réserve | Owner | Date cible | Statut |
|---|---|---|---|---|
| MEDIUM | JWT de session en `localStorage` (`utils/authSessionStorage.ts:13,28`, clé `auth_data_v1`) — migration cookie HttpOnly + rotation | feature auth dédiée (hors périmètre J8-SEC, backlog §7) | prochaine feature auth | OUVERT (tracé, hors gate) |
| LOW | Enveloppes chiffrées hors clés LLM déchiffrées hors vault : `CloudConnectionProfile.model.ts:353,370`, `userToolRun.service.ts:298` — à faire converger vers un service de déchiffrement unique si nouveau secret ajouté | `09-architecte-applicatif` | revue de jalon suivante | OUVERT (tracé) |
| LOW | Route legacy `POST /api/llm-configs` accepte encore `apiKey` en écriture (chiffrée, write-only ; chemin canonique = `POST /api/llm/credentials`) — désactivation envisagée post-J8-SEC | `03-backend` | post-J8-SEC | OUVERT (tracé) |
| LOW | CSP Report-Only : `connectSrc` autorise `http://localhost:*` / `http://127.0.0.1:*` (règle locaux US-SEC-06) — à réévaluer lors du durcissement CSP (hors périmètre §7, US dédiée) | `02-securite` | US durcissement CSP (post-J8-SEC) | OUVERT (tracé) |

Gate §9 (2026-12-01) : **0 CRITIQUE / 0 HIGH ouvert** — signé dans le backlog §9 et la PR US-SEC-10.
