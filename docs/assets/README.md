# Assets documentaires (captures d'écran)

Emplacement des captures référencées par les pages `docs/`.

**Phase P4 en pause** (arbitrage propriétaire n°4 du 30/12/2026 : captures réalisées après validation du livrable, avant J11). À ce titre, ce dossier ne contient encore aucune capture.

## Conventions quand P4 reprendra

- Viseur fixe **1440 × 900**, thème sombre, données de démonstration propres et identiques d'une capture à l'autre.
- Noms **minuscules sans accent** (ex. `04-historique-snapshot.png`), un dossier par page de documentation.
- PNG optimisés (cible < 300 Ko) ou WebP ; GIF de démo < 8 Mo (ou MP4 lié).
- **Aucune clé, e-mail ou donnée réelle visible** — revue @02 systématique.
- Chaque capture porte un **texte alternatif** dans la page qui la référence.
- Automatisation prévue : `npm run docs:screenshots` (job Playwright manuel, hors CI bloquante) qui rejoue le parcours sur données de démo.

## Captures déjà réalisées par le propriétaire (à intégrer en P4)

6 captures locales non versionnées : `capture-1` (carte Atelier avec nodes liés + trigger), `capture-2` (node trigger CRON Armer/Désarmer), `capture-3` (panneau Historique + Snapshots), `capture-4` (menu Snapshot/Historique), `capture-7` (page Gérer vos workflows, cartes par état), `capture-8` (onglet Supervision, usage LLM 30 j). + preuves E2E existantes réutilisables : `Guides/Features/J10-RUNTIME/preuves/EZIM-G1-03/` (CRON armé/désarmé, webhook).
