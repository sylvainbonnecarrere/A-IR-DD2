---
statut: vivant
jalon: J10 — Jalon 4 (Monitoring Live)
dernière-revue: 2026-12-29
propriétaire: @02
---

# REVUE @02 — Proposition de contrat P8 zero-secret JSON I/O (arbitrage N)

**Objet relu :** `PROPOSITION-CONTRAT-P8-zero-secret-json-io.md` (branche `vibe/jalon4-e07-e13-monitoring`, commit `2d857725`).
**Référentiel de comparaison :** `US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md` (contrat **figé**, validé propriétaire 29/12/2026).
**Verdict @02 : validation CONDITIONNELLE — 4 amendements bloquants avant implémentation + 1 arbitrage propriétaire (plafonds).**
**Constats vérifiés dans le code le 29/12/2026** (`j10WorkflowRuns.routes.ts`, `middleware/rateLimiter.ts`, `server.ts`, `domain/execution/runtimeEvent.contract.ts`).

## 1. Points validés

| Point | Verdict |
|---|---|
| Route `GET /api/j10/workflows/:workflowId/runs/:runId/nodes/:nodeId/io-preview` | ✅ Conforme : `requireAuth` + `j10RunsRateLimiter` (60 req/min/user) + montage `/api/j10` = conventions existantes |
| Ownership 403/404 | ✅ Conforme, avec précision : convention J10 = **404 si inexistant, 403 si existe mais autre propriétaire** (anti-oracle d'énumération, `j10WorkflowRuns.routes.ts:216-221`) |
| Réponse whitelistée `{runId, nodeId, inputs, outputs, truncated, redactions}` | ✅ Bon (deny-by-default sur la forme) |
| `redactions` = noms de clés uniquement, jamais valeurs | ✅ Conforme aux règles de journalisation du contrat figé §4 |

## 2. Amendements bloquants (à intégrer avant implémentation)

### A1 — Scan de secrets en valeur (trou principal)
La proposition ne caviarde que **par clé**. Un secret écho dans une **valeur** sous une clé anodine (message LLM, résultat `web_fetch`) passerait tel quel. Le test « scan du body » §2.4 ne remplace pas un mécanisme.
→ **Amender** : ajouter le scan par motifs du contrat figé §2.2 (`sk-[A-Za-z0-9_-]{16,}`, `Bearer \S+`, `-----BEGIN … PRIVATE KEY-----`, `AKIA[0-9A-Z]{16}`, `ghp_[A-Za-z0-9]{30,}`, `xox[baprs]-`, JWT `eyJ…\.eyJ…`, URLs `://user:pass@`) → `"[REDACTED]"`, avec tests dédiés (secret injecté en valeur sous clé anodine, à tous niveaux).

### A2 — Matching de clés : substring insensible à la casse, pas chemin pointillé exact
Le « caviardage par chemin pointillé » exact rate les variantes de casse (`ApiKey`, `APIKEY`) et l'imbrication.
→ **Amender** : matching **substring insensible à la casse sur le nom de clé**, en réutilisant/étendant `RUNTIME_EVENT_SENSITIVE_KEYS` (`backend/src/domain/execution/runtimeEvent.contract.ts`) — mécanisme existant éprouvé.

### A3 — Liste de clés à compléter
Manquants vs contrat figé §2.1 et existant : `session`, `jwt`, `credential`, `id_token`, `proxy-authorization`, `x-auth-token`, `passphrase`, `accesskey` — et la PII déjà présente dans l'existant : `email`, `userId`, `username`, `fullName` (zero-secret + minimisation PII).

### A4 — Gouvernance du contrat figé à réintégrer
- **Taxonomie `ZEROSECRET_*`** (§4 du contrat figé) + règles de logs : **jamais la valeur du secret dans les logs**, métadonnées seules (`runId`, `nodeId`, code, nom de clé), serveur uniquement ; compteurs agrégés exposables à l'UI.
- **Fail closed** : `ZEROSECRET_SANITIZATION_FAILED` → réponse `500 ZEROSECRET_PREVIEW_UNAVAILABLE`, **jamais le payload brut**.
- **Ordre explicite caviarder → tronquer → sérialiser** + **test d'ordre** : secret placé *après* la position de troncature d'un payload géant → absent de la réponse.
- Compteurs `originalSize` / `previewSize` dans la réponse (en plus de `truncated`).

## 3. Plafonds : divergence soumise à arbitrage propriétaire

Le contrat figé validé propriétaire (29/12) prévoit **4 Ko/node, 512/car, profondeur 4, 50 clés/objet, 20 éléments/tableau**. La proposition passe à **16 Ko total / 4 Ko par entrée-sortie / 50 entrées / profondeur 5** et **supprime** les plafonds par champ et par tableau.

**Position @02 :** 16 Ko acceptable comme **plafond absolu maximal** **si** on conserve **512 caractères/champ** et **20 éléments/tableau** (sinon un seul champ géant type HTML `web_fetch` sature tout l'aperçu) ; profondeur 5 acceptable. Toute dérogation au contrat figé validé propriétaire revient au **propriétaire** — à trancher avant implémentation.

## 4. Alerte annexe A (vigilance transcript)

La proposition évoque « **ou champ additif sur la trace existante** » : **à proscrire** si cela sérialise `machineSnapshot.transcript` brut (cf. annexe A du contrat figé : `GET /runs/:runId` aplatit ce transcript sans sanitisation visible à la lecture). L'**endpoint dédié** lisant uniquement des events sanitizés est la bonne option ; tout champ additif eventual doit passer par le **même sanitizer**.

## 5. Tests bloquants à ajouter (§2.4 de la proposition complété)

En plus des tests listés par la proposition : secrets en **valeur** sous clé anodine (A1) ; variantes de casse/imbrication de clés (A2) ; clés manquantes A3 ; **test d'ordre** caviardage-avant-troncature (A4) ; **fail closed** (échec sanitisation → 500 typé, pas de payload) ; **logs** : aucune valeur secrète dans les logs structurés ; compteurs `originalSize`/`previewSize`.

## 6. Suite

- Agent Jalon 4 : intégrer A1–A4 + tests §5 dans le plan E13 avant implémentation ; trancher avec @03 le séquencement du correctif lecture transcript (annexe A).
- Propriétaire : arbitrer les plafonds (§3).
- Tout écart au contrat figé = amendement du contrat + test dans la même PR, revue @02/@10-securite-audit.
