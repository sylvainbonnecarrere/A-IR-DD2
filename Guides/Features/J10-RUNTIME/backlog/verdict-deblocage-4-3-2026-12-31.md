# Proposition de verdict de déblocage §4.3 + cadrage COM/MCP — 2026-12-31

**Statut :** PROPOSITION soumise à l'**arbitrage propriétaire @09** — ne vaut pas verdict acté.
**Références :** rapport d'audit `j10-backlog-cloture-gains-faisabilite-partie1.md` (§4.3, §4.4, §4.9 + arbitrages propriétaire 29/12) ; synthèse `synthese-chantier-point5-securite-2026-12-31.md` ; dossier de revue groupée `revue-groupee-point5-securite-2026-12-31.md`.

## 1. Rappel de la condition non négociable (§4.3)

> « Aucune US "persistance backend COM" ni MCP tant que les points L1–L4 ne sont pas soldés. »
> Arbitrage propriétaire 29/12 : mener la réflexion **§4.3 + §4.4 + §4.9 en un chantier commun** « sécurité + registre d'outils/MCP ».

## 2. État des lieux au 2026-12-31

| Exigence | État |
|---|---|
| L1 (3a + 3b) | ✅ mergé #205 `21b41a8` — revue @02 + verdict @09 — insight-55 |
| H6(a,b) | ✅ mergé #207 `dd23f4d` — insight-56 |
| L3 (CSP bloquante prod + Monaco ESM) | ✅ mergé #208 `28926d4` — insight-57 |
| L2 (JWT localStorage → cookie HttpOnly) | ✅ mergé #209 `b009db9` — insight-58 |
| L3b (scoping connect-src) | ✅ mergé #210 `0698c2c` — insight-59 |
| H6(c) (scoping web_fetch graphe V2) | ✅ mergé #211 `ccffe1d` — insight-60, proposition validée @02 avant code |
| L4 (egress staging, ops) | ◐ self-test **local** OK (Git Bash, machine Windows, 2026-12-31 — preuve `732fb8d8`) — **install + `--check` sur l’hôte staging Linux : À FAIRE** (@04 ops, garde n°2) (écart @02 #issuecomment-8266829850) |
| Dette deps (contexte) | ✅ #206 `7630978` — audits 0 high/0 critical |

## 3. Proposition de verdict

**La condition §4.3 est PROPOSÉE LEVÉE SOUS DEUX CONDITIONS DE GARDE**, à acter par @09 :

- **Garde n°1 — Revue groupée @02/@03/@10** : le dossier de revue groupée (`revue-groupee-point5-securite-2026-12-31.md`) est prêt à transmettre ; l'avis écrit des relecteurs (conforme / écarts) est requis avant l'ouverture de la première US COM/MCP.
- **Garde n°2 — QA staging DoD §8 restante** : CSP bloquante prod (topologie `frontend-dist`), connect-src scopé dans les DEUX sens (temps réel socket.io, SSE, LLM locaux `localhost`/`127.0.0.1`/`[::1]`), web_fetch publication + runtime, **install L4 + `--check` sur l’hôte staging Linux**, `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod (voir `plan-qa-staging-dod8-2026-12-31.md`).

**Justification de la proposition** : tous les lots code sont mergés avec revue @02 + verdict @09 ; L4 = self-test local OK, **install staging restant (garde n°2)** ; la posture de sécurité résultante est documentée (synthèse §4) : zero-secret navigateur renforcé, CSP bloquante sans `unsafe-eval`, routes locales authentifiées, clé API jamais acceptée hors vault, garde-fous web_fetch conservés et actionnables, audits 0 high/0 critical. Les deux gardes restante sont des **vérifications de terrain** (revue humaine groupée + QA staging), pas des chantiers de code.

**Points soumis à l'arbitrage @09 :**
1. Lever la condition §4.3 **maintenant sous les deux gardes**, ou **attendre** la revue groupée + QA staging avant de l'acter ?
2. Ordre de passage au chantier COM/MCP (voir §4 ci-dessous).
3. Rappel : **point 6 use-cases triggers PM/QA** (reco propriétaire attendue) — **J11-MEDIAS ne s'ouvre pas avant** (décision @09 actée).

## 4. Cadrage proposé du chantier COM/MCP (§4.3 + §4.4 + §4.9 en chantier commun)

Conformément à l'arbitrage propriétaire du 29/12 (chantier commun « sécurité + registre d'outils/MCP »).

### Phase 0 — Conditions de garde (avant toute US COM/MCP)
- Revue groupée @02/@03/@10 (dossier prêt) + QA staging DoD §8 (`plan-qa-staging-dod8-2026-12-31.md`).
- `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod avant redémarrage.

### Phase 1 — §4.9 registre d'outils unique + §4.4 tests fonctions natives (avant connecteurs persistants)
- **§4.9** : registre d'outils unique, commun au chat et au runtime J10 (extension au-delà de `web_fetch`) — owner proposé @16-runtime-engine-specialist, avec @17/@13.
- **§4.4** : test de contrat par fonction native du sandbox (`bash`, `write`, `edit`, `multi_edit`, `ls`, `read`, `todo_read`, `todo_write`, `agent`, `web_fetch`, `web_search`) — entrée invalide, cas nominal, sortie du workspace refusée, délai, taille — **règle « désactiver par défaut toute fonction sans test »** — owner proposé @05/@11/@16.
- Séquencement audit : §4.4 + §4.9 **en même temps**, avant les connecteurs persistants.

### Phase 2 — Persistance backend COM + MCP (après Phases 0–1)
- **Persistance COM** : jetons OAuth (Notion, messagerie…) chiffrés **via le vault** (`CredentialVaultService` = seul déchiffreur, pattern L1-3a), scopage `userId` strict, rate limiting sur les nouvelles routes d'auth (règle CodeQL actée), zero-secret navigateur (cookies HttpOnly L2).
- **MCP** : serveur MCP adossé au **registre d'outils unique** de la Phase 1 (les fonctions natives sandbox sont des candidats MCP natifs — hypothèse actée 29/12).
- Principes non négociables : contrats additifs sans défaut zod, locks non touchés sauf nécessité tracée, garde-fous jamais affaiblis (preuves par tests), revue @02 owner sur chaque lot + verdict @09.

## 5. Issue attendue

Arbitrage @09 sur : (a) lever la condition §4.3 sous les deux gardes, (b) valider le cadrage en 3 phases, (c) lancer la Phase 0 (revue groupée + QA staging) avec @02/@03/@10/@04.

## 6. Arbitrage @09 (2026-12-31) — après avis @02 #issuecomment-8266829850

- **Écart L4 confirmé et corrigé** dans ce dossier : `732fb8d8` = self-test **local** (Git Bash), pas un `--check` staging. L4 n’est pas exécuté sur staging → **L4 non soldé**, traité dans la garde n°2.
- **Verdict §4.3** : la levée n’est actée **définitive qu’après clôture des DEUX gardes** — garde n°1 = les 3 avis écrits @02/@03/@10 postés sur la PR #212 + écart L4 corrigé (fait) ; garde n°2 = QA staging DoD §8 incluant install L4 + `--check` staging + `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod. **Aucune US COM/MCP n’ouvre avant.**
- **Cadrage COM/MCP 3 phases : validé** (Phase 0 = gardes, Phase 1 = §4.9 registre + §4.4 tests fonctions natives, Phase 2 = persistance COM vault + MCP).
- Point 6 use-cases triggers PM/QA : seul bloqueur de J11-MEDIAS (inchangé).
