---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Recommandations — lot 3a (vue d'ensemble), 2026-12-30

## Livré (cette PR)
- `Guides/ARCHITECTURE_GUIDE.md` → **`Guides/00-vue-d-ensemble/ARCHITECTURE_GUIDE.md`** (`git mv`, historique préservé) + en-tête `statut: vivant` ajouté.
- Références mises à jour dans la même PR : `Guides/README.md` (4 occurrences : lien index + 2 code spans + lien ressources), `Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md` (2), `Guides/UX/UX_FEATURES_GUIDE.md` (2 code spans, forme racine `Guides/00-vue-d-ensemble/...` stable quel que soit l'emplacement du fichier référent).
- **Gate `doc-links` strict vert** après déplacement.
- Non édités volontairement : preuves figées (`preuves/EZIM-G1-03/architecture-strict.txt`) et documents de plan (US P5, prompts de lot) qui décrivent le déplacement — ce sont des records de planification, pas des liens vivants.

## Correction d'inventaire (vs étude PR #194)
- L'étude estimait « 7 .vibe/prompts » référents pour 3a : **vérification directe = 0 référence `.vibe/` à `ARCHITECTURE_GUIDE`** (le grep initial kombiné matched le motif `adr/`). Périmètre réel 3a : 1 fichier déplacé + 3 fichiers référents vivants mis à jour.

## Reste à faire
- **Lot 3d** (feu vert propriétaire) : périmètre indépendant = SECURITE → `30-securite/`, UX → `40-ux/`, TODO → `60-suivi/`, INSIGHTS racine → `70-insights/`, runbook INFRA-MONGOOSE-9 → `50-operations/` ; exclusions documentées (tout `J10-RUNTIME/` et `J9-LLM/` = lots 3b/3c). Note : `Guides/UX/UX_FEATURES_GUIDE.md` bougera en 3d — ses liens vers le guide d'architecture sont en forme racine, donc stables.
- **Lots 3b/3c** : à l'étude (PR #194) — 3b à planifier après stabilisation des use-cases triggers ; 3c après vérification de la migration 009.
- **P6** : gouvernance AGENTS.md + création du dossier `adr/` (décisions durables).
- **P4** captures : en pause (arbitrage n°4). Parcours B / cas d'usage : exécution propriétaire/@08 en parallèle.
