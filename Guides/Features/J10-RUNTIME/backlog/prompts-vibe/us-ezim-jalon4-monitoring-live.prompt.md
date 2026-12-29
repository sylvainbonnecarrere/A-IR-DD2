# Prompt Vibe — Jalon 4 : BOS → Monitoring Live (2 onglets) — US-J10-E07 + E13, gates WF-11/WF-12

> **VALIDATIONS REÇUES — lancer depuis le dernier `origin/main`** : gate **Jalon 2 VALIDÉE** (#172 `39faaee` + #173 `6e79eaa`), gate **Jalon 3 VALIDÉE** (#174 `837304e`, WF-10 ✓ CI run `52632771048`). Point ouvert Jalon 3 : arbitrage **L** (purge différée des snapshots `run` par le worker de clôture — à confirmer avec **@16** ; masquage `hiddenFromHistory` déjà en place, non bloquant).
> **Contrat Jalon 4** : `US-AGENTS/GATE-JALON-4-VALIDATION.md` + référentiel `audit-etats-header-snapshots-monitoring-airdd2-v3.md` (§6, §8 WF-11/WF-12, §9 P7/P8/P8b). US : **US-J10-E07** (`US-J10-E07-monitoring-live.md`, @18 + @16) + **US-J10-E13** (`US-J10-E13-monitoring-nodes-io.md`, @18 + @03 + @02/@10). Arbitrages **M/N/O actés** : M = indicateurs agrégés réutilisent events/runs existants (confirmer @16) ; **N = contrat zero-secret de l'aperçu JSON I/O figé SOLDÉ : contrat FIGÉ sur main `ae0e55a`, référentiel obligatoire — voir §1b** (plafonds de taille + liste des clés sensibles caviardées côté backend avant sérialisation HTTP, tests backend bloquants — P8) ; O = confinement final de l'Arrêt d'urgence (retrait des cartes Gérer ses workflows, P7) en vérifiant qu'aucune action urgente n'est perdue (Désactiver reste sur le menu de publication + cartes).
> Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/jalon4-<us>-<suffix>`, 6 locales, CI verte au head, ≥1 insight §10 par US, DoD §8. **WF-11 (2 onglets) + WF-12 (lien complet depuis le toast rouge) verts en CI** requis pour le verdict @09. Zero-secret intact (jamais de secret côté navigateur). Contrats additifs sans défaut zod.

## 0. Conditions de départ

1. `git fetch origin main && git checkout -b vibe/jalon4-e07-e13-<suffix> origin/main`.
2. Lire `GATE-JALON-4-VALIDATION.md`, le référentiel v3 §6/§8/§9, les US E07/E13, et l'état post-Jalon 3 : snapshots unifiés (`hiddenFromHistory`, origines v3), Historique dans le flux, lifecycle 6 états.

## 1. US-J10-E07 — Monitoring Live onglet 1 (WF-11, WF-12)

- Page BOS → Monitoring Live, **2 onglets** : onglet 1 = indicateurs globaux (1 h/24 h/7 j — events/runs existants, M), santé runtime/prérequis (ex-badges « Runtime bloqué — Mongo < 7.0 » explicatifs), historique erreurs/logs avec **auteur lisible (P8b)**, **Arrêt d'urgence confiné (P7)** ; renommage menu latéral.
- Onglet 2 (E13) : tableau filtrable par node (config, exécutions, inférences, tokens/coût, latence, erreurs) + logs structurés + **aperçu JSON I/O caviardé/tronqué côté backend avant sérialisation HTTP (P8, contrat figé par @02 = N)**.
- **WF-12** : lien complet depuis le toast rouge vers Monitoring Live.

## 1b. Contrat zero-secret FIGÉ — référentiel obligatoire de E13 (arbitrage N soldé 29/12, main `ae0e55a`)

`Guides/Features/J10-RUNTIME/US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md` (rédigé par @02, validé propriétaire, **figé** — tout écart = amendement du contrat + test dans la même PR + revue @02).

- **Plafonds** : 4 Ko par node (JSON sérialisé), 512 car./champ, profondeur 4, 50 clés/objet, 20 él./tableau ; réponse avec `truncated`, `originalSize`, `previewSize`.
- **Caviardage** : denylist de clés (`RUNTIME_EVENT_SENSITIVE_KEYS` + ajouts §2.1) + scan de secrets en valeur (§2.2 : `sk-…`, `Bearer`, PEM, `AKIA`, `ghp_`, `xox`, JWT, URLs avec credentials) → `"[REDACTED]"` total, aucun préfixe/suffixe de secret dans l’aperçu.
- **Ordre non négociable** : caviarder → tronquer → sérialiser, **côté backend avant sérialisation HTTP, jamais côté navigateur**. **Fail closed** : si la sanitisation échoue → rien n’est sérialisé, `500 ZEROSECRET_PREVIEW_UNAVAILABLE`.
- **Taxonomie `ZEROSECRET_*`** (§4) : codes stables (`REDACTED_KEY`, `REDACTED_VALUE`, `TRUNCATED`, `STRUCTURE_LIMIT`, `SOURCE_UNSANITIZED`, `SANITIZATION_FAILED`), logs serveur = métadonnées seules (jamais la valeur du secret), compteurs agrégés exposables à l’UI (badge « aperçu expurgé »).
- **Tests backend bloquants §3** dans la DoD E13 / gate WF-11 : clés à tous niveaux, secrets en valeur, troncature + **test d’ordre** (secret après la position de troncature absent), pas de payload brut, ownership 403, non-régression anti-leak.
- **Annexe A — vigilance transcript brut** : `GET /runs/:runId` (`j10WorkflowRuns.routes.ts`) sérialise `AgentTurnTrace.machineSnapshot.transcript` sans sanitisation → **ne JAMAIS utiliser ce transcript brut pour l’aperçu E13**. Correctif lecture = solution ① : même fonction partagée de caviardage/troncature sur toute sérialisation de transcript + tests zero-secret sur cette route. Solutions ② (sanitisation à l’écriture) et ③ (`ZeroSecretSerializer` central toutes routes j10) = **hors Jalon 4** (chantier sécurité §4.3/4.4/4.9) → à signaler dans l’insight §10, ne pas implémenter maintenant.
- **Séquencement proposé du correctif lecture transcript** (à trancher avec @03, arbitrage propriétaire) : **PR séparée dédiée juste après E13** (route différente, tests zero-secret propres), ou commit distinct dans la PR E13 si petit.

## 2. Tests et gate

- Spec E2E Jalon 4 : WF-11 (2 onglets peuplés) + WF-12 (lien) ; tests backend zero-secret bloquants pour le caviardage (N/P8).
- Non-régression : Jalon2 (WF-02…08), Jalon3 (WF-10), Gate 1 Parcours, Gate 2 Preuve, Phase 3, semi-E2E anti-leak.

## 2b. Impact documentation (règle P6 n°3 — note de préparation `backlog/jalon4-docs-impact-preparation.md`)

- Le Jalon 4 change des écrans → dans la PR : si `docs/` existe, mettre à jour la page `docs/monitoring-live.md` + signaler les captures à refaire ; **sinon** (P3 en pause) déposer un TODO référencé dans la note de préparation (ne PAS créer `docs/` tant que P3 est en pause — décision propriétaire).
- Ne déplacer aucun fichier `Guides/` : les **7 chemins protégés** (backlog J1-docs §4) ne sont pas impactés par le Jalon 4 — vérifier et le mentionner dans la PR.
- Ne pas toucher aux `@see Guides/WIP/*` morts de `workflow.controller.ts` (résolu en P5, doc) — hors scope code.

## 3. Hors scope (rappel clôture J10 — rapport doc PR #175, §4.3 condition non négociable)

- **Aucune US « persistance backend COM » ni MCP tant que les lots sécurité L1–L4 (§4.3) ne sont pas soldés** (@02 owner) : 3a apiKey llm-configs, 3b local-llm/lmstudio optionalAuth, 3c JWT localStorage→cookie HttpOnly, 3d CSP bloquante, 3e egress staging.
- **H6 web_fetch** (US nouvelles installations — scoping du garde-fou à valider par **@02-sécurité** avant cadrage) ; Gate 3 ops ; US-SEC (Monaco ESM) ; React Flow 12 (§4.7) ; J11-MEDIAS après replay global WF-01…WF-13.

- Insight §10 de E13 : consigner l’annexe A (transcript brut `GET /runs/:runId`), les codes `ZEROSECRET_*` implémentés, et tout écart au contrat (amendement + test même PR + revue @02).
## 4. Livraison

- `GATE-JALON-4-VALIDATION.md` §2 cochée au verdict ; README prompts + §10 ; ≥1 insight par US.
