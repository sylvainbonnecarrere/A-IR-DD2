# Runbook — migrations J9-LLM (déploiement)

Procédures opérationnelles des scripts de migration du backend. Chaque script est **idempotent et
rejouable sans effet de bord** : un document déjà migré n'est plus resélectionné.

## Procédure générale de déploiement (QA / prod)

1. **Mongo up** : `cd backend/docker && docker-compose --env-file ../.env up -d` (ou service Mongo
   équivalent) — vérifier `mongosh --quiet --eval "db.runCommand({ ping: 1 }).ok"` → `1`.
2. **Build** : `cd backend && npm run build` (`tsc`) — en mode prod le backend sert `dist/`, un
   ancien `dist` sert l'ancien code (leçon 2026-12-04, voir `erreurs/2026-12-04-qa-csp-inline-stale-server.md`).
3. **Script de migration** (rejouable) : `cd backend && npm run migrate:<nom>` — le script se
   connecte via `MONGODB_URI` (`.env`), ne fait **aucune suppression**, loggue un résumé + un log
   par document migré (ids uniquement, jamais de secret).
4. **Restart** du backend (systemd `airdd2-backend.service` ou process dev) pour prendre le
   nouveau `dist/`.
5. **Vérification** : relire quelques documents migrés (`capabilities` peuplé, `customizedFields`
   inchangé) et rejouer une lecture d'un ancien workflow (les lecteurs sans `capabilities`
   retombent sur le resolver `resolveAgentCapabilities` — inchangé).

## `migrate:agent-capabilities` — US-J9-17 (backfill `capabilities`)

- **Runner** : `backend/src/migrations/009_agent_capabilities_backfill.ts`, commande
  `cd backend && npm run migrate:agent-capabilities` (direction `up` seule autorisée).
- **Effet** : pour chaque `agent_prototypes` / `agent_instances` sans `capabilities` persistées
  (champ absent ou tableau vide), dérive les capabilities depuis le descripteur catalogue du
  modèle référencé (résolution d'alias `legacy_model_aliases` incluse, ex. `gpt-4o` → `gpt-5`)
  pour les **providers actifs** (`llm_configs.enabled: true`). Provider local/inconnu ou désactivé
  → **aucune écriture** (le resolver runtime garde son repli `descripteur ?? ['Chat']`).
- **Non destructif** : `$set: { capabilities }` uniquement ; `customizedFields` jamais modifié ;
  aucun `$unset`/`$pull`. Idempotent : second run = 0 écriture.
- **Tests** : `backend/src/__tests__/j9-17-agent-capabilities-backfill.test.ts` (suite Mongo CI
  `backend-tests-mongo` : fixtures anciennes, alias, provider désactivé, idempotence 2 runs,
  round-trip Mongoose obligatoire — incident 2026-12-07).
- **Recette QA (compte existant `testATtest.fr`)** : dump du compte → rejouer le script →
  vérifier prototypes/instances migrés (`capabilities` cohérents avec le modèle actuel) +
  workflows intacts ; rejouer une seconde fois → aucune écriture.

## Autres migrations existantes

- `npm run migrate:workflow-v1-v2` — migration graphe V1→V2 (`src/migrations/008_…`), voir
  `Guides/Features/REFONTE/README.md` §1.3.
- `npm run migrate:media-reference-catalog` — backfill catalogue médias (`src/migrations/006_…`).
- `npm run migrate:security-ownership-indexes`, `npm run migrate:user-functions:eol`.
