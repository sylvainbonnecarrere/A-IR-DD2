---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-29
propriétaire: @10
---

# US-J1-DOC-P0 — Hotfix vitrine : LICENSE + README honnête (phase P0)

**Référentiel obligatoire :** audit régulier v3 (29/12/2026), Partie 2 phase P0 et Partie 1 §4.1.
**Branche :** `vibe/j10-docs-readme-7d377b2a`. **Base :** main. **Prérequis :** accord explicite du propriétaire sur le type de licence (question P1, max 5 questions).

## 1. Décision et objectif

- Créer un fichier `LICENSE` à la racine correspondant au badge MIT affiché dans le README (à confirmer avec le propriétaire avant rédaction). Sans `LICENSE`, le code est « tous droits réservés » quoi que dise le badge — risque juridique pour tout réutilisateur.
- Retirer du README racine les affirmations fausses ou périmées depuis le 02/12/2026, notamment toute présentation de COM/API/BDD comme fonctionnelle alors que la persistance backend n'existe pas (COM = POC local).
- Signaler (ou retirer provisoirement) les captures du README antérieures à J10 (mars–juin 2026 : ancienne carte, ancienne page de gestion).
- **Hors scope :** réécrire le README (c'est P2) ; toucher au code applicatif (interdit).

## 2. Agents

- **Owner principal :** `@10-documentaliste`.
- **Contributeurs :** `@02-securite` (relecture des affirmations de sécurité), `@09-architecte-applicatif` (arbitrage licence + validation des affirmations retirées), propriétaire (confirmation du type de licence).
- **Fichiers :** `LICENSE` (nouveau), `README.md` (édition ciblée uniquement).

## 3. Analyse d'impact

- Aucun impact fonctionnel : aucun chemin de code ne référence `LICENSE` ; le README n'est lu par aucun script (vérifié dans P1, sinon listé comme chemin protégé).
- Risque : badge licence du README incohérent si le propriétaire choisit une autre licence → le badge est alors retiré ou corrigé dans la même PR.

## 4. DoD

- [ ] `LICENSE` présent à la racine, type confirmé par le propriétaire, cohérent avec le badge.
- [ ] README : plus aucune affirmation périmée sur COM/API/BDD/persistance ; captures périmées retirées ou marquées « à refaire (P4) ».
- [ ] CI verte (aucun test ne lit le README — à confirmer en P1).
- [ ] PR dédiée, séparée de P2.

## 5. Plan

1. Question au propriétaire : type de licence (MIT annoncé ?).
2. Rédiger `LICENSE`.
3. Audit ligne à ligne des 30 premières lignes + sections fonctionnalités du README contre l'état réel du code (COM en POC local, runtime = `web_fetch` seul, pas de MCP).
4. PR P0, CI verte.
