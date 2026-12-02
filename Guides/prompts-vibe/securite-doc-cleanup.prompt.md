# Prompt Vibe — Nettoyage & consolidation de la documentation post-J8-SEC

> À lancer dans une session Vibe sur le dépôt, en invoquant **`@10-documentaliste`**.
> Branche : `vibe/doc-securite-cleanup-f45792` depuis `main`. PR vers `main` (draft), un commit par tâche.

## 0. Contexte

Le jalon **J8-SEC (Zero-Secret Browser)** est **clôturé** sur `main` (2026-12-01, PR #45–#56 mergées, gate §9 signé GO, 0 CRITIQUE/HIGH — voir `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` §9/§10). Le dossier `Guides/Features/SECURITE/` contient encore des artefacts de chantier (prompts Vibe consommés, erreurs journalisées, insights individuels) qu'il faut consolider. Les README racine/backend doivent refléter le modèle de sécurité livré (vault write-only, proxy SSE, 410, AUCUNE clé dans le navigateur).

**Règles strictes** : aucun changement de code, de tests ou de CI. Docs en français (sauf README racine, voir tâche C). Aucun secret commité. `npm run format:changed` vert. `npm run audit:workflow-architecture:strict` doit rester **OK** (ne jamais écrire de littéraux de patterns V1 type `Workflow.nodes[]` / `Workflow.edges[]` dans les docs). Liens markdown valides. Ne cite que des descriptions de commits, jamais de SHAs.

## A. Nettoyer `Guides/Features/SECURITE/` — ne garder que le backlog + synthèse

Structure cible :

```text
Guides/Features/SECURITE/
├── README.md                  (mis à jour, voir B)
├── backlog/
│   └── sec-zero-secret-browser-backlog.md   (inchangé, c'est la source de vérité)
└── insight/
    └── synthese-insights.md   (NOUVEAU, unique fichier d'insights)
```

Actions :

1. **Supprimer** `backlog/prompts-vibe/` (prompts consommés, le backlog suffit).
2. **`insight/`** : pour chaque fichier `insight-*.md`, vérifier dans le backlog §10 (« Historique des revues d'insights avant merge ») si l'insight a été traité (décision INTÉGRÉ / VALIDÉ / CORRIGÉ / REPORTÉ avec destination). Ceux qui ont une décision → résumés en 2-3 lignes dans `synthese-insights.md` (insight, décision, où c'est parti). Ceux qui n'ont **pas** de décision → les évaluer maintenant (règle du backlog : intégrer ce qui vaut le coup dans une US existante ou reporter avec owner), **ajouter la ligne de décision au §10 du backlog**, puis résumer aussi dans la synthèse. Ensuite supprimer tous les `insight-*.md` individuels. Cas particulier : `insight/recommandations-architecte.md` — s'il contient encore des réserves OUVERTES (JWT localStorage, etc.), le garder comme tracker vivant et le référencer depuis la synthèse ; sinon le fondre dans la synthèse.
3. **`erreurs/`** : avant suppression, vérifier que chaque leçon est déjà capturée dans le backlog §10 (c'est le cas pour la plupart : pattern `res.on('close')`, faux positif CodeQL cleartext-storage, env sandbox Node 22, deps locales périmées…). Si une leçon n'est nulle part, ajouter une ligne au §10 d'abord. Puis **supprimer tout le dossier `erreurs/`**.
4. Ne PAS toucher au contenu du backlog (sauf les ajouts de lignes §10 demandés ci-dessus).

## B. Mettre à jour `Guides/Features/SECURITE/README.md`

- Refléter la structure lean ci-dessus (ne plus référencer `erreurs/`, `prompts-vibe/`, ni les `insight-*.md` individuels ; pointer vers `backlog/` et `insight/synthese-insights.md`).
- L'état final §6 reste (clôture J8-SEC, preuves). Ajouter une ligne « Post-clôture (2026-12-02) : dossier allégé — backlog + synthèse d'insights uniquement ».

## C. README racine `README.md` — checklist explicite (ne rien oublier)

- [ ] **Supprimer** la ligne fausse `*Last updated: J4.3 — March 2026*` **et** le paragraphe français juste après (taux de réussite Jest / `npm run test:settingsmodal:report`) qui est obsolète — les dates appartiennent à l'historique git, pas au README.
- [ ] **Uniformiser la langue** : le fichier est actuellement en anglais (badges, highlights) puis en français (section « 🇫🇷 À propos » en queue). Choisir **l'anglais** comme langue unique du README racine et traduire la section française en anglais (les `Guides/` restent en français).
- [ ] Mettre à jour la section sécurité : remplacer « Enterprise security — JWT auth, AES-256-GCM encrypted API keys, per-user persistence » par le modèle livré post-J8-SEC : **zero-secret browser** (les clés API ne quittent jamais le serveur : vault write-only AES-256-GCM, proxy LLM BFF en SSE, endpoints `get-api-key*` → 410, modèles locaux en direct loopback sans clé, sortie LLM sanitizée DOMPurify + CSP, gates CI de sécurité) + lien vers `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md`.
- [ ] Vérifier « 9 cloud LLM providers » (toujours d'actualité : 9 adapters enregistrés côté proxy) et toute autre affirmation datée (J4.x, mars 2026, « clés en localStorage », etc.) : corriger ou supprimer.
- [ ] Parcourir tout le fichier : aucune info obsolète restante.

## D. Backend — README et doc d'architecture

- [ ] Il n'existe **pas** de `backend/README.md` → **le créer** (concis) : stack (Node **24.22.1** épinglé `.nvmrc`/`engines`, Express 4, MongoDB 6/Mongoose, Zod v4, Passport JWT, socket.io, passerelle Docker sandbox), couches, **proxy LLM BFF zero-secret** (contrats `src/domain/llm/`, vault write-only `POST /api/llm/credentials`, SSE `POST /api/llm/completions`, `GET /api/llm/usage/summary`, 410 sur `get-api-key*`, adapters par provider), worker durable + verrou de workspace, commandes (`npm ci` puis `npm run dev`/`build`/`test`, `ci:node25:runtime`), liens vers `documentation/`, `docker/README.md` et `Guides/Features/SECURITE/`.
- [ ] `backend/documentation/architecture/ARCHITECTURE_BACKEND.md` : vérifier la section LLM — si elle décrit encore l'ancien chemin (clés déchiffrées vers le front / appels directs), la réécrire pour décrire proxy + vault + adapters + 410 ; sinon juste ajouter un paragraphe de synthèse J8-SEC avec lien.
- [ ] Balayer `backend/documentation/` et `backend/docker/README.md` pour « Last updated » / dates J4.x / affirmations obsolètes sur les clés API.

## E. Balayage des références cassées et invariants obsolètes

- [ ] `grep -rn` dans les docs (`AGENTS.md`, `README.md`, `FEATURES.md`, `DOCUMENTATION_MAP.md`, `Guides/README.md`, `.vibe/prompts/10-documentaliste.agent.md`, `Guides/`) les références aux chemins supprimés (`SECURITE/erreurs`, `prompts-vibe`, `insight-03`, `insight-10`, `insight-06`, `insight-08`…) → mettre à jour ou supprimer.
- [ ] `.vibe/prompts/10-documentaliste.agent.md` contient un invariant **obsolète** post-J8-SEC (« clés API en mémoire uniquement côté session client, jamais dans localStorage en mode authentifié ») → le remplacer par le modèle zero-secret (aucune clé API côté navigateur ; vault write-only côté serveur ; guest = sessionStorage + wipe à la fermeture).
- [ ] `AGENTS.md` : vérifier que sa section sécurité reflète J8-SEC (zero-secret, proxy, 410) et ne contredit pas le nouveau README.

## F. Rapport (obligatoire dans la description de PR)

- Liste des fichiers supprimés / conservés, avec la raison pour chaque insight (traité où / en synthèse).
- Liste des lignes §10 ajoutées au backlog (insights non traités évalués).
- Liste des corrections README racine + backend.
- Preuves : `npm run format:changed` vert, `npm run audit:workflow-architecture:strict` → OK, aucun fichier hors docs modifié (`git diff --stat` : seulement `*.md` et suppressions).
