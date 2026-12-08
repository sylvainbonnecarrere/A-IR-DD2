# insight-02 — US-J10-02 : state machine de tour agentique 100 % pure, rejouée à l'identique front/back (2026-12-08)

## §1 — Symptôme / risque adressé

RAPPORT-ARC-1 §3.3-A + §15 arbitrage 8 + critère #23 : une seule machine de décision pour les
tours agentiques, compilable des deux côtés, **sans import croisé** `front -> backend/src` (le
tsconfig front exclut `backend/`, le backend compile sous sa propre racine). Le risque : deux
implémentations de la boucle agentique (une front, une back) qui divergent silencieusement —
risque ARC-1 « divergence des reducers front/backend » (critique). Le sous-risque packaging :
importer le domaine depuis le front casserait le build ; recopier « à la main » divergerait.

## §2 — Ce qui a été livré

- `backend/src/domain/agentTurn/agentTurnStateMachine.ts` — machine immuable pure : états
  `pending/running/tool_call/waiting_human/blocked/done/error`, table de transitions figée,
  `dispatchAgentTurn` sans I/O, décisions §3.3-A (finale vs tool call, validation, dédup,
  transcript, `maxTurns`, classification `provider`/`protocol`/`tool`). Effets = ports
  `AgentTurnEffect`, exécutés uniquement via `executeAgentTurnEffects(effects, handlers)` avec
  adaptateurs **injectés**.
- Miroir front **byte-à-byte** `types/agentTurn/` (copie identique, zéro dépendance npm ajoutée,
  pas de zod côté front).
- `agentTurnFixtures.ts` — 12 fixtures communes avec `expectedTrace` embarquée ; rejouées des
  deux côtés (`__tests__/agentTurnFixtures.parity.test.ts` back, `tests/unitaires/agentTurn/`
  front) : chaque côté compare `formatTrace` à la trace attendue (ARC-1 #23).
- Gate `scripts/ci/guard-agent-turn-isolation.mjs` (+ self-test + job CI `j10-agent-turn-gate`) :
  parité byte-à-byte du miroir, pureté du package (scan `node:*`/`require`/`process`/`window`/
  `document`/`fetch`/… hors commentaires), anti-import-croisé dans les deux sens.

## §3 — Leçons / règles pour les prochaines US

- **Miroir byte-à-byte + gate > import partagé** : dans ce repo (deux tsconfig disjoints, zéro
  workspace), la parité se prouve par copie identique vérifiée en CI, pas par un chemin
  d'import commun. Toute évolution du package doit être recopiée dans `types/agentTurn/` —
  le gate bloque sinon (self-test validé).
- **Les fixtures embarquent leur trace attendue** : le test de parité de chaque côté rejoue
  les mêmes fixtures et compare à la même trace ; avec un code identique (gate), les traces
  sont identiques par construction — la comparaison de traces détecte toute divergence
  résiduelle (ex. comportement dépendant de l'environnement).
- **Les effets restent des descripteurs** : `call_llm`/`run_tool`/`request_human`/`emit_final`
  sont des données ; seuls les runners (US-J10-05 serveur, navigateur) injectent les
  adaptateurs concrets — le domaine ne connaît ni LLM, ni outil, ni sandbox.
- Vérillé localement : tsc 0 (front+back), 30 tests back + 16 tests front verts, gate PASS +
  self-test, eslint 0 warning sur les nouveaux fichiers.

## §4 — Pour la prochaine US (US-J10-03)

La persistance Mongo consommera les `AgentTurnTraceEntry` (`seq` monotone) comme journal de
contrôle rejouable ; ne jamais persister les effets non exécutés sans idempotence (risque
« duplication d'effet externe après replay », ARC-1 §13).
