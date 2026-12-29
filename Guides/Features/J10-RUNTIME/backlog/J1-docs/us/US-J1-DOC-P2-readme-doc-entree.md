---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-29
propriétaire: @10
---

# US-J1-DOC-P2 — README vitrine + documents d'entrée (phase P2)

**Référentiel obligatoire :** audit régulier v3 (29/12/2026), Partie 2 phase P2 + « Conseils pour le README ».
**Branche :** `vibe/j10-docs-readme-7d377b2a`. **Prérequis :** P0 livrée (LICENSE + hotfix README).

## 1. Décision et objectif

- `README.md` (anglais, ~150 lignes max) selon le plan imposé de l'audit : titre + une phrase + ligne d'état honnête ; badges vérifiables uniquement (CI réel, Node, licence — seulement quand `LICENSE` existe) ; une démonstration visuelle (GIF du parcours, produit en P4) ; démarrage rapide ≤ 5 commandes (si l'installation en une commande n'existe pas, l'écrire comme objectif + ouvrir une US `docker compose up` démo) ; listes « ce qui fonctionne / ce qui est prévu » ; 5–7 choix d'ingénierie vérifiés dans le code (coffre de clés chiffré + proxy LLM, sandbox Docker, file de runs MongoDB avec baux, releases figées + replay, protections `web_fetch`, CI E2E 100 % UI) ; un schéma d'architecture ; section « construit avec une équipe d'agents IA sous gouvernance » ; liens vers `docs/`, `Guides/README.md`, `CONTRIBUTING.md`, licence.
- `README.fr.md` : même plan, version française.
- `CONTRIBUTING.md` court : installer, tester, ouvrir une PR.
- **À éviter :** jargon interne (J10, EZIM, gate, @09) ; paragraphes production ; plus d'une capture en tête ; chiffres non recalculés.

## 2. Agents

- **Owner principal :** `@10-documentaliste`.
- **Contributeurs :** `@07-designer-ux` (démonstration visuelle, captures), `@09-architecte-applicatif` (validation des choix d'ingénierie cités — chacun vérifié dans le code), `@08-testeur-e2e` (badge CI réel, job E2E cité), `@13-providers-llm` (nombre de fournisseurs/modèles, recalculé).
- **Fichiers :** `README.md`, `README.fr.md`, `CONTRIBUTING.md` (racine).

## 3. Analyse d'impact

- Aucun impact fonctionnel. Risque : chiffres (tests, langues, fournisseurs) repris de l'audit sans recalcul → chaque chiffre est recalculé (commandes lancées) ou retiré.

## 4. DoD

- [ ] README EN ≤ ~150 lignes, plan imposé respecté, zéro jargon interne, badges tous vérifiables.
- [ ] `README.fr.md` même plan ; `CONTRIBUTING.md` opérationnel (commandes testées).
- [ ] Chaque choix d'ingénierie cité est vérifié dans le code (commit/fichier cité en revue, pas dans le README).
- [ ] PR dédiée, CI verte.

## 5. Plan

1. Recalcul des chiffres (tests, langues i18n, fournisseurs, jobs CI) par commandes réelles.
2. Rédaction README EN + FR + CONTRIBUTING selon le plan imposé.
3. Revue @09 (vérité des affirmations) + @07 (visuels) ; PR.
