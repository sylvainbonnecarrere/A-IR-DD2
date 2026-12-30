---
statut: vivant
jalon: J10 — Jalon 4 (Monitoring Live)
dernière-revue: 2026-12-29
propriétaire: @02
---

# CONTRAT ZERO-SECRET — Aperçu JSON I/O (Jalon 4, US-J10-E13, arbitrage N)

**Statut : contrat FIGÉ** — validé par @02-securite et le propriétaire le 29/12/2026, avant implémentation (arbitrage N, `GATE-JALON-4-VALIDATION.md` §3).
**Référentiels :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §9 (P8 acceptée sous contrainte serveur), `GATE-JALON-4-VALIDATION.md` §3 (arbitrage N), `US-J10-E13-monitoring-nodes-io.md`, invariants zero-secret (`AGENTS.md` §4).
**Portée :** tout endpoint backend qui sérialise un aperçu JSON des entrées/sorties de nodes (agrégation onglet 2 Monitoring Live, et par extension toute sérialisation de données de run — voir annexe A).

## 0. Principes non négociables

1. Caviardage + troncature **côté backend, avant sérialisation HTTP**, jamais côté navigateur (P8 / arbitrage N).
2. **Deny-by-default** : denylist de clés sensibles + scan de valeurs ; en cas de doute → caviarder.
3. Réutiliser l'existant sans l'affaiblir : `RUNTIME_EVENT_SENSITIVE_KEYS`, `sanitizeRuntimeEventValue`, refine anti-sensitive de `RuntimeEventPayloadSchema` (`backend/src/domain/execution/runtimeEvent.contract.ts`), `maskedHint` ≤ 4 caractères (`backend/src/domain/llm/credentials.contract.ts`), ownership check (403 `RUN_FORBIDDEN`).
4. Ordre de traitement figé : **caviarder → tronquer → sérialiser**. Un secret tronqué reste un secret : le caviardage précède toujours la troncature.
5. Le navigateur ne reçoit que l'aperçu expurgé ; **aucune logique de caviardage côté front**.
6. **Fail closed** : si la sanitisation échoue, on ne sérialise rien (erreur typée, §4) — jamais le payload brut.

## 1. Plafonds de taille et troncature

| Paramètre | Plafond | Règle |
|---|---|---|
| Plafond **total absolu** de la réponse d'aperçu | **16 Ko** | au-delà : troncature globale + `truncated: true` |
| Aperçu par entrée/sortie (node) | **4 Ko** | au-delà : troncature + `truncated: true` |
| Valeur chaîne par champ | **512 caractères** | marqueur `…[tronqué: N cars]` |
| Profondeur JSON | **5 niveaux** | au-delà : `{"…": "profondeur limitée"}` |
| Clés par objet | **50** | au-delà : tronqué + marqueur |
| Éléments par tableau | **20** | au-delà : tronqué + marqueur |

> **Amendement acté par le propriétaire le 30/12/2026** (commit `a1f4f31`, position @02 de `REVUE-02-CONTRAT-P8.md` §3 retenue) : plafond absolu relevé à **16 Ko** et profondeur à **5** ; **512 car./champ et 20 él./tableau conservés** (condition @02). Revue @02 requise sur cet amendement (même PR).

La réponse expose `truncated`, `originalSize`, `previewSize` (transparence UI). Justification : 16 Ko absolu / 4 Ko par I/O bornent l'exposition et la bande passante tout en gardant un aperçu utile ; 512/car évite les payloads géants (ex. HTML renvoyé par `web_fetch`).

## 2. Clés sensibles à caviarder

**2.1 Denylist de clés** (substring, insensible à la casse) — reprise de `RUNTIME_EVENT_SENSITIVE_KEYS` + ajouts :
- Existant conservé : `secret, token, password, authorization, apiKey, apikey, cookie, session, jwt, privatekey, credential, email, userId, username, fullName`
- Ajouts : `bearer`, `x-api-key`, `accesskey`, `clientsecret`, `refreshtoken`, `idtoken`, `set-cookie`, `x-auth-token`, `proxy-authorization`, `passphrase`
- Familles justifiées : identifiants providers LLM, sessions/auth, headers HTTP, clés cryptographiques, PII (cohérent zero-secret + minimisation).

**2.2 Scan de secrets en valeur** (indispensable — un secret peut être écho dans un message LLM ou un résultat d'outil, sans clé sensible) : motifs `sk-[A-Za-z0-9_-]{16,}`, `Bearer \S+`, `-----BEGIN … PRIVATE KEY-----`, `AKIA[0-9A-Z]{16}`, `ghp_[A-Za-z0-9]{30,}`, `xox[baprs]-`, JWT (`eyJ…\.eyJ…`), URLs `://user:pass@`. Toute valeur matchant → `"[REDACTED]"`.

**2.3 Remplacement** : `"[REDACTED]"` total. **Interdit** dans l'aperçu I/O : tout préfixe/suffixe de secret (le `maskedHint` ≤ 4 cars reste réservé au vault credentials).

## 3. Tests backend bloquants exigés (CI verte avant merge E13)

1. **Clés** : pour chaque clé de 2.1, payload avec la clé à tous niveaux (racine, imbriqué ×3, dans tableau) → réponse HTTP sans clé ni valeur.
2. **Valeurs** : chaque motif de 2.2 injecté en valeur (champ anodin, message LLM, résultat tool) → secret absent, `[REDACTED]` présent.
3. **Troncature** : payload > 16 Ko total → réponse ≤ 16 Ko + compteurs ; par entrée/sortie > 4 Ko → tronquée ; champ > 512 tronqué ; profondeur > 5, tableaux > 20 bornés ; **test d'ordre** : secret placé *après* la position de troncature d'un payload géant → absent de la réponse (prouve caviardage-avant-troncature).
4. **Pas de payload brut** : comparaison champ à champ avec le document Mongo source.
5. **Ownership** : run d'autrui → 403 (existant, à conserver).
6. **Non-régression** : tests anti-leak existants (US-SEC-09/10, `credentials.contract.test.ts`, refine runtimeEvent) verts.

## 4. Classification et journalisation des erreurs (taxonomie `ZEROSECRET_*`)

Exigence propriétaire (29/12/2026) : les erreurs possibles doivent être **classables et logguables** pour être remontées ultérieurement dans les pages de l'application (BOS → Monitoring Live / panneau d'audit).

**Codes stables** (enum backend versionnée ; tout ajout = amendement de ce contrat + test dans la même PR) :

| Code | Niveau | Déclencheur | Comportement |
|---|---|---|---|
| `ZEROSECRET_REDACTED_KEY` | info | clé de la denylist 2.1 caviardée | aperçu servi expurgé |
| `ZEROSECRET_REDACTED_VALUE` | warn | secret détecté en valeur (motif 2.2) | aperçu servi avec `[REDACTED]` |
| `ZEROSECRET_TRUNCATED` | info | plafond de taille §1 atteint | aperçu tronqué + compteurs |
| `ZEROSECRET_STRUCTURE_LIMIT` | info | profondeur/clés/tableaux §1 atteints | aperçu tronqué + marqueur |
| `ZEROSECRET_SOURCE_UNSANITIZED` | error | source détectée non sanitizée (ex. transcript brut, annexe A) | **refus d'alimenter l'aperçu** + erreur typée |
| `ZEROSECRET_SANITIZATION_FAILED` | error | échec du caviardage/troncature | **fail closed** : rien n'est sérialisé, réponse `500 ZEROSECRET_PREVIEW_UNAVAILABLE` |

**Règles de journalisation :**
- **Jamais** la valeur du secret ni le payload dans les logs ; uniquement des métadonnées : `runId`, `nodeId`, code, **nom** de la clé caviardée (jamais sa valeur), tailles originale/tronquée, horodatage.
- Logs **côté serveur uniquement** (logger structuré existant) ; aucun événement WS vers le navigateur ne contient le détail.
- **Compteurs agrégés exposables à l'UI** (sans jamais transmettre de secret) : ex. badge « aperçu expurgé — 3 champs caviardés, tronqué » dans Monitoring Live ; les codes `ZEROSECRET_*` deviennent ainsi remontables dans les pages de l'application et le panneau d'audit.
- `ZEROSECRET_REDACTED_VALUE` et `ZEROSECRET_SOURCE_UNSANITIZED` sont des signaux d'audit à revoir à chaque jalon (faux positifs / sources à assainir).

## 5. Gouvernance du contrat

- Figé = ce document ; toute évolution (nouvelle clé sensible, nouveau motif, nouveau plafond) = amendement + test dans la même PR, revue @02/@10-securite-audit.
- Denylist, motifs et plafonds = **constantes backend versionnées**, pas de configuration prod modifiable sans revue.

## Annexe A — Point de vigilance signalé (@02, 29/12/2026) : transcript brut de `GET /runs/:runId`

**Constat (read-only)** : `backend/src/routes/j10WorkflowRuns.routes.ts` (GET `/runs/:runId`) aplatit `AgentTurnTrace.machineSnapshot.transcript` et le sérialise **sans sanitisation visible à la lecture**. Or un transcript (messages LLM, résultats d'outils `web_fetch`) peut contenir des secrets **en valeur**. L'endpoint d'agrégation E13 ne doit donc **jamais** réutiliser ce transcript brut.

**Meilleures solutions recommandées (par ordre) :**

1. **Correctif lecture immédiat** (bloque E13) : ne jamais sérialiser `machineSnapshot.transcript` brut ; appliquer à toute sérialisation de transcript la **même fonction partagée** de caviardage/troncature du présent contrat ; tests backend zero-secret sur cette route (§3).
2. **Sanitisation à l'écriture (structurel)** : assainir dans l'orchestrator **avant persistance** d'`AgentTurnTrace.machineSnapshot` (deny-by-default type `RuntimeEventPayloadSchema`) — la lecture devient sûre par construction ; les runs historiques restent couverts par le correctif lecture (1).
3. **Défense en profondeur** : centraliser dans un service backend `ZeroSecretSerializer` utilisé par **toutes** les routes j10 qui sérialisent des données de run (events, transcript, aperçus) — une seule implémentation du contrat, testée une fois, réutilisée partout.
4. **Détection** : journaliser `ZEROSECRET_SOURCE_UNSANITIZED` (§4) quand une source non sanitizée alimente une réponse, pour audit à chaque jalon.

**Séquencement proposé :** (1) maintenant, avec US-J10-E13 ; (2)+(3) dans le chantier sécurité §4.3/§4.4/§4.9 (réflexion commune actée par le propriétaire le 29/12/2026).

**Livré :** solution ① implémentée par **PR #191** (branche `vibe/j10-sec-annexe-a-transcript`, 2026-12-30) — `GET /runs/:runId` ET `GET /runs/:runId/trace` passent le transcript par `buildZeroSecretPreview` avant `res.json` (fail-closed `500 ZEROSECRET_PREVIEW_UNAVAILABLE`) ; 8 tests bloquants §3/§4. Solutions ②/③ : chantier sécurité §4.3/§4.4/§4.9 (voir `backlog/recommandations-annexe-a-2026-12-30.md`). Revue @02-sécurité requise avant merge (gouvernance §5).

