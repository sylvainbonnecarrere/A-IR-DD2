# Prompt Vibe — Clôture documentaire de J9-LLM (agent documentaliste `@10-documentaliste`)

> Branche : `vibe/cloture-j9-docs-f45792` depuis `main` à jour. Agent : **`@10-documentaliste`**.
> Contexte : J9-LLM est clos (US-J9-00…24 mergées, QA vagues 1–6 corrigées, PR #72–#103).

## Vérification préalable (faite par le responsable, à re-vérifier rapidement)

Tous les `Guides/Features/J9-LLM/insight/insight-*.md` (17 fichiers) sont évalués au §10 du
backlog (décision NOTÉ/DÉVELOPPÉ/REPORTÉ pour chacun). Aucun insight majeur oublié.

## Mission

1. **Mettre à jour `Guides/Features/J9-LLM/README.md`** pour refléter l'état CLOS du jalon :
   - statut « clos 2026-12-08 », périmètre livré (descripteur/catalogue, adapters 11 providers,
     detach-on-edit, capabilities prototype+instance, boutons canvas, plafond coût, Bedrock,
     corrections QA vagues 1–6) ;
   - pointeurs vers J10-RUNTIME (recadré par RAPPORT-ARC-1) et J11-MEDIAS (specs dans
     `backlog/capabilities-specifiques.md`) ;
   - §10 du backlog = journal de revue, ne pas le vider.
2. **Vider les dossiers `erreurs/` et `insight/`** de J9-LLM : déplacer leur contenu dans
   `Guides/Features/J9-LLM/archive/` (conserver `README.md` de chaque dossier, mis à jour :
   « archivé en clôture de jalon le 2026-12-08 — voir backlog §10 pour les décisions »).
   Ne rien supprimer : tout est archivé, pas détruit.
3. Mettre à jour `DOCUMENTATION_MAP.md` si J9 y est référencé.
4. `npm run format:changed`, `npm run audit:workflow-architecture:strict`, gates PASS.

## Règles

- PR ouverte dès le premier push ; attendre la CI verte au head (`gh pr checks`) avant de
  déclarer livré ; déposer ≥1 fichier insight (ici : `Guides/Features/J10-RUNTIME/insight/` ou
  note de clôture) — ou justifier dans le rapport si aucun.
- Rapport : `État d'avancement` + `Handoff` dans le backlog J9 §11 (nouvelle ligne « Clôture
  documentaire »).
