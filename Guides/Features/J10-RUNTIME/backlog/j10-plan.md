# J10-RUNTIME — plan point par point (2026-12-07, main = `3430061`)

## P1 — Médias natifs en cloud proxied (image/vidéo/maps) — SPEC PRÉPARÉE

Source : `J9-LLM/backlog/capabilities-specifiques.md` 2026-12-04 (Q2). Contrat : étendre le canal
SSE `domain/llm/` (ajouts rétrocompatibles) avec un canal média (upload préalable → `fileId`, ou
chunks base64) ; endpoints `POST /api/llm/media` ; mapping par adapter (Gemini `files`/
`generateVideos`, OpenAI images/videos, xAI `/v1/images` + `/v1/videos` **asynchrone
`request_id` + polling** — insight-23, Mistral Voxtral audio). Front : visibilité boutons =
descripteur ∩ serverHas (au lieu de `!cloudProxied`). Garde-fous : taille max, allowlist mime,
aucun secret navigateur, médias jamais persistés (TTL éphémère). Owner : `@13-providers-llm` +
`@03-backend`. **QA-testable : OUI** (bouton image sur instance cloud → panel → génération réelle).

## P2 — Voice input / bouton micro (Voxtral & co) — SPEC PRÉPARÉE

Source : `capabilities-specifiques.md` 2026-12-07 (Q1). `MediaRecorder` → upload BFF → STT provider
(Voxtral natif / Whisper) → transcription injectée dans le prompt. Owner : `@06-frontend` +
`@13-providers-llm`. **QA-testable : OUI** (bouton micro visible si `voiceInput` résolu, panel,
envoi flux sonore).

## P3 — Matrice capabilities complète (11 providers) — report Q3

Étendre la matrice E2E de US-J9-24 (échantillon 6 providers) à **tous les providers** × toutes les
capabilities du schéma, avec contre-vérification back. Owner : `@13-providers-llm`.
**QA-testable : partiel** (tests auto ; revue visuelle manuelle).

## P4 — Garde-fous web_fetch au niveau run autonome — REPORTÉ (insight-14 §2)

Refuser un run web_fetch sans `allowed_domains`/`max_uses` au niveau du run (pas seulement à
l'activation du workflow), 422. Owner : `@03-backend`. **QA-testable : OUI**.

## P5 — Gemini : blocs `thinking` signés en multi-tour — REPORTÉ (insight-15 §2)

`formatHistory` ignore les `blocks` signés → les renvoyer en multi-tour. Owner :
`@13-providers-llm`. **QA-testable : OUI** (run multi-tour Gemini, golden).

## P6 — Sandbox : résidus egress L3/L4 — BLOQUANT runs autonomes (insight-02 §1/§3)

Contournement in-process du garde-fou applicatif (syscall brut) et mode `restricted` = bridge L3
non filtré. Remède : barrière réseau — iptables `DOCKER-USER` côté gateway hôte (allowlist IPs
résolues) ou proxy d'egress dédié sur réseau custom, branché dans `airdd2-docker-gateway`.
Owner : `@02-securite` + `@04-cicd-installation`. **QA-testable : OUI** (tentative d'egress depuis
un run sandbox → bloquée au noyau, loguée).

## P7 — Mongoose 9 (major) — migration dédiée (PR dependabot #76 clôturée 2026-12-07)

Breaking changes API ; campagne de tests Mongo dédiée. Patch 8.24.12 couvre l'advisory courant.
Owner : `@03-backend`. **QA-testable : non** (infra, tests auto + recette déploiement).

## P8 — Leases Mongo pour le runtime (insight-02 note)

J10-RUNTIME réutilisera les leases Mongo (pas de `Map` in-memory) pour la reprise après crash.
Owner : `@03-backend`. **QA-testable : non** (tests auto).

## Ordre proposé

W1 : P1 (médias cloud proxied) ∥ P6 (sandbox egress) — valeur QA + sécurité. W2 : P2 (voix) ∥
P4+P5 (garde-fous/thinking). W3 : P3 (matrice complète). Infra en parallèle : P7, P8.

## Axes à trancher (responsable)

- **A1** : médias — upload synchrone préalable (`POST /api/llm/media` → `fileId`) vs chunks SSE ;
  taille max (proposition 20 Mo) ; stockage éphémère TTL (jamais de persistance de contenu).
- **A2** : sandbox — proxy d'egress dédié vs iptables `DOCKER-USER` (coût/complexité, perf) ; et
  P6 est-il bloquant pour le premier run autonome J10, ou J10 médias livrable d'abord ?
- **A3** : P7 (mongoose 9) dans J10 ou jalon infra dédié J11 ?
- **À éclaircir** : politique de rétention des médias uploadés (TTL, chiffrement au repos si
  disque) — proposition : éphémère uniquement, jamais de stockage durable de contenu utilisateur.
