# Insight-51 — US-SEC-Annexe-A : correctif lecture zero-secret du transcript `GET /runs/:runId` (solution ①)

**Contexte :** TODO @09 priorité n°2. Annexe A du contrat
`CONTRAT-ZERO-SECRET-APERCU-IO.md` : `GET /api/j10/runs/:runId` aplatit
`AgentTurnTrace.machineSnapshot.transcript` et le sérialisait **brut** — un
transcript (messages LLM, résultats `web_fetch`) peut contenir des secrets en
valeur. Correctif lecture avec le sanitizer partagé Jalon 4 (réutilisé tel quel).

## Règles notées (réutilisables)

### 1. Correctif lecture = sanitizer partagé AVANT res.json, forme de réponse inchangée

- Appliquer `buildZeroSecretPreview(transcript, { runId }).preview` à la place du
  tableau brut, dans un try/catch qui retourne `500` typé
  `ZEROSECRET_PREVIEW_UNAVAILABLE` en cas d'échec (**fail closed**, jamais le
  payload brut). **Ne pas ajouter de champs à la réponse** : une réponse 200 sans
  secret reste identique (testé par deep-equal), les compteurs restent prouvés au
  niveau sanitizer (tests unitaires §3.3).
- Le pattern d'erreur des routes io-preview se réutilise tel quel :
  `(error as { code?: string }).code ?? 'ZEROSECRET_PREVIEW_UNAVAILABLE'`.

### 2. Audit des sources : grep `machineSnapshot` dans TOUTES les routes

- L'audit a révélé une **seconde route concernée** : `GET /runs/:runId/trace`
  (`j10Runs.routes.ts`) sérialisait aussi le transcript brut — corrigée dans la
  MÊME PR. Après correctif, les seuls `machineSnapshot` restants sont des chemins
  d'**écriture** (worker/orchestrator = solution ②, chantier sécurité séparé).
- `ZEROSECRET_SOURCE_UNSANITIZED` : si aucun chemin non sanitizé ne subsiste,
  le documenter (« aucun chemin restant ») plutôt que d'ajouter une détection
  inutile.

### 3. Tests routes zero-secret (pattern §3 du contrat)

- **Fixtures assemblées dynamiquement** (segments concaténés) pour les secrets
  factices — GitGuardian scanne le source ET l'historique des PR.
- **Test d'ordre au niveau route** : message géant (~20 Ko via champs ≤ 512 car.)
  PUIS message avec secret → le secret est absent de la réponse HTTP + marqueur
  de troncature présent ; les compteurs (`originalSize`/`previewSize`/`truncated`)
  sont assertés en appelant le sanitizer sur le même payload.
- **Convention de marge existante** : les tests du sanitizer tolèrent
  `totalBytes + 100` pour le marqueur de troncature (le fallback de troncature
  échappe les quotes JSON à la re-sérialisation) — aligner les assertions routes
  sur cette convention plutôt que le plafond strict.
- **Fail closed simulé** : `jest.spyOn` sur le module sanitizer (les imports
  nommés ts-jest sont des accès de propriété au call time → le spy fonctionne)
  pour faire throwing `buildZeroSecretPreview` → assert 500 typé sans secret.
- **Non-régression anti-leak** : relancer la suite `anti-leak` en plus des tests
  des routes modifiées.

## Arbitrages / suites

- Solutions ② (sanitisation à l'écriture orchestrator) et ③ (serializer global)
  : chantier sécurité §4.3/§4.4/§4.9 — **non implémentées ici**, sort proposé dans
  `backlog/recommandations-annexe-a-2026-12-30.md`.
- Point détecté pour @02 : le fallback de troncature globale peut dépasser de
  quelques octets les 16 Ko en présence de nombreuses quotes JSON (convention
  `+100` existante) — amendment de contrat éventuel, hors scope de cette PR.
