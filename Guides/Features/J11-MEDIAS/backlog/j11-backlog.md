# Backlog J11-MEDIAS (créé 2026-12-08 — specs prêtes dans J9-LLM/backlog/capabilities-specifiques.md)

Découpe en **2 US** (décision responsable 2026-12-08, réponse Q2) avec owners détaillés :

## US-J11-01 — Canal média BFF backend : upload `POST /api/llm/media` → `fileId`, SSE binaire, mapping adapters

- **Agents responsables** : `@13-providers-llm` (lead, mapping adapters : Gemini files/generateVideos,
  OpenAI images/videos, xAI `/v1/images` + `/v1/videos` async request_id+polling — insight-23,
  Mistral Voxtral audio `input_audio`) + `@03-backend` (endpoint upload, stockage éphémère TTL 24 h,
  canal média dans le contrat SSE additif) + `@02-securite` (revue : taille max 20 Mo, allowlist
  mime, aucun secret navigateur, jamais de persistance de contenu).
- **Criticité** : critique. **Dépendances** : J10-RUNTIME phase 2–3 (queue/runtime serveur).
- **Risques** : fuite de contenu média en dehors du vault ; taille/DoS.
- **Impacts/tests** : contrat additif + golden par adapter + test upload (taille/mime) + TTL.
- **Critères d'acceptation** : upload → fileId, génération image/vidéo via proxy, 0 secret front.
- **QA testable** : ✅ oui. **État** : ⏳.

## US-J11-02 — Front : boutons/panels médias sur le bloc agent + voix (Voxtral micro) + design

- **Agents responsables** : `@06-frontend` (lead) + `@14-designer-blur` (design des panels/boutons,
  charte APP_DESIGN §7) + `@07-designer-ux` (revue UX).
- **Criticité** : haute. **Dépendances** : US-J11-01 (fileId dispo), US-J9-15 (boutons capability-driven
  déjà en place — la visibilité passe de `!cloudProxied` à `descripteur ∩ serverHas`).
- **Risques** : logique dans V2AgentNode (interdit) ; MediaRecorder permissions.
- **Impacts/tests** : boutons image/vidéo/maps visibles si cap résolue, panels par modèle
  (capabilityConfig), bouton micro Voxtral (MediaRecorder → upload → STT → prompt), i18n ×6.
- **Critères** : QA vague 4 bloc 3 (Voxtral dispo + caps visibles ; médias en cloud proxied
  fonctionnels). **QA testable** : ✅ oui. **État** : ⏳ après US-J11-01.

## §10 — Revue

| Date | Élément | Décision |
|---|---|---|
| 2026-12-08 | Création J11-MEDIAS, split en 2 US avec owners (`@13`+`@03`+`@02` / `@06`+`@14`+`@07`) | VALIDÉ |
