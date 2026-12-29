---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-29
propriétaire: @09
---

# US-J1-DOC-P6 — Gouvernance documentaire : règles dans `AGENTS.md` + en-tête de statut (phase P6)

**Référentiel obligatoire :** audit régulier v3 (29/12/2026), Partie 2 phase P6 « Gouvernance à ajouter à `AGENTS.md` » + « En-tête obligatoire de chaque document technique vivant ».
**Branche :** `vibe/j10-docs-readme-7d377b2a`. **Prérequis :** aucun — peut être mené en parallèle de P5.

## 1. Décision et objectif

Ajouter à `AGENTS.md` les 6 règles de gouvernance :

1. Une US ne crée un nouveau fichier de documentation que si aucune section existante ne convient ; elle met à jour la page vivante concernée.
2. Un insight dont le §10 est « évalué » est archivé au jalon suivant.
3. Toute US qui change un écran met à jour la page `docs/` correspondante et signale la capture à refaire (ou relance `docs:screenshots`).
4. Les décisions durables s'écrivent en ADR courte (`Guides/00-vue-d-ensemble/adr/`), pas dans un insight.
5. Le contrôle des liens relatifs est un job CI.
6. Le README et `docs/installation.md` sont revérifiés (commande exécutée sur installation propre) à chaque fin de jalon.

Et instaurer l'en-tête de statut obligatoire sur tout document technique vivant de `Guides/` :

```markdown
---
statut: vivant | historique | remplacé-par: <chemin>
jalon: J10
dernière-revue: AAAA-MM-JJ
propriétaire: @NN
---
```

Un document `historique` ne reçoit plus de modification ; il est lié depuis le document qui le remplace.

## 2. Agents

- **Owner principal :** `@09-architecte-applicatif` (rédaction et arbitrage des règles).
- **Contributeurs :** `@10-documentaliste` (application de l'en-tête sur les documents vivants de son périmètre), `@04-cicd-installation` (règle n°5 dépend du job CI de l'US P5).
- **Fichiers :** `AGENTS.md`, en-têtes des documents `Guides/` concernés.

## 3. Analyse d'impact

- `AGENTS.md` est référencé par 5 occurrences de chemins dans le dépôt et suivi par les agents `.vibe/` : la modification est **additive** (nouvelle section), aucune section existante n'est altérée.
- Attention : `AGENTS.md` est une instruction projet prioritaire — la section ajoutée doit rester cohérente avec les invariants existants.

## 4. DoD

- [ ] Les 6 règles présentes dans `AGENTS.md`, section dédiée et additive.
- [ ] En-tête de statut appliqué aux documents vivants du périmètre J1-docs (puis étendu en P5).
- [ ] Revue @09 ; PR dédiée, CI verte.

## 5. Plan

1. Rédaction de la section gouvernance (additive) dans `AGENTS.md`.
2. Application de l'en-tête sur les documents du dossier J1-docs.
3. Revue @09 ; PR.
