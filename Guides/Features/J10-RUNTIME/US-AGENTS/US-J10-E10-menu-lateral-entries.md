# US-J10-E10 — Menu latéral : retrait des entrées sans page dédiée (audit v3 §9, P4) — Jalon 1

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §9 (**P4 acceptée : retrait, pas de badge « à venir »**), revue UX 2026-12-21 finding 1.1.
**Jalon :** 1 — Socle transverse. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`.

## 1. Décision et objectif

- **Problème réel prouvé** (revue UX 2026-12-21, page 1) : le menu latéral promet des pages qui n'existent pas distinctement — `/bos/monitoring`, `/bos/analytics`, `/com/vector-db`, `/com/mcp`, `/com/hub`, `/phil/rag`, `/phil/files`, `/tim/polling`… retombent toutes sur des vues génériques (`utils/robotPageRouting.ts`).
- **Objectif** (arbitrage §9 **P4**) : **retirer du menu latéral** les entrées sans page dédiée (ou dont la route retombe sur une vue générique) **jusqu'à leur spécification**. **Pas de badge « à venir »** : des liens morts badgés dégradent la lisibilité autant que les badges techniques retirés du header.
- **Périmètre** : entrées BOS « Analytics & coûts », « Gouvernance utilisateurs », « Playground public » ; entrées COM (`/com/vector-db`, `/com/mcp`, `/com/hub`) ; PHIL (`/phil/rag`, `/phil/files`…) ; TIM (`/tim/polling`…) — inventaire exact à figer en §5.
- **Point d'arbitrage @09 (recommandation)** : **« Monitoring en direct »** — la page **BOS → Monitoring Live** est spécifiée (v3 §6) mais livrée au **Jalon 4**. Recommandation : **conserver** « Monitoring en direct » jusqu'au Jalon 4 (route existante, deviendra Monitoring Live), ou le retirer maintenant et le réintroduire au Jalon 4. **Pas de gate WF dédiée** : validation par tests composant + verdict @09 en gate Jalon 1.
- **Ce que l'US ne fait pas** : ne supprime **aucune route** (`robotPageRouting.ts` inchangé — les URL directes restent accessibles, comportement assumé) ; ne touche pas au chantier TIM (P9/P11) ; zero-secret inchangé.

## 2. Agent responsable

- **Owner principal** : `@06-frontend` (navigation).
- **Contributeurs** : `@09-architecte-applicatif` (arbitrage P4, §1), `@18-canvas-supervision-ui`, `@10-documentaliste` (documentation de la navigation).
- **Fichiers sous responsabilité** : `data/robotNavigation.ts` (lignes 47+, 106-135), `components/IconSidebar.tsx`, i18n si libellés, tests.

## 3. Analyse d'impact

- **UI** : menu latéral épuré ; les robots restent présents avec leurs pages réelles.
- **Navigation** : aucune route supprimée ; seuls les items de menu sont retirés.
- **Jalon 4** : « Monitoring en direct » → **Monitoring Live** (v3 §6) selon arbitrage.

## 4. Dépendances

- **Jalon 4 (US-J10-E07)** pour « Monitoring en direct » → Monitoring Live.
- **Condition de passage à l'US suivante** : tests composant navigation verts + arbitrage @09 consigné en gate Jalon 1 (pas de WF dédiée).

## 5. Contrats et spécification fonctionnelle

- **Inventaire figé des entrées retirées** (à confirmer en gate) : BOS Analytics & coûts / Gouvernance utilisateurs / Playground public ; COM vector-db / mcp / hub ; PHIL rag / files / libraries / knowledge ; TIM polling / rate-limiting / async (hors Scheduling et Triggers qui ont des pages).
- **Entrées conservées** : pages réelles (Dashboard/Carte, Gestion, Scheduling, Triggers, Connexions API, Bases de données, Functions, Prototypage…) + **« Monitoring en direct » selon arbitrage @09**.
- **Interdit** : badge « à venir » ; suppression de routes ; nouvelle source de vérité de navigation.

## 6. Erreurs et politique de dégradation

- URL directe d'une entrée retirée : route existante inchangée (vue générique), comportement assumé et documenté.
- Aucune erreur applicative introduite ; 0 erreur console.

## 7. UX et texte utilisateur

- Menu latéral épuré, uniquement des destinations réelles ; libellés inchangés pour les entrées conservées ; i18n ×6 si libellés touchés.
- Accessibilité : testids des items de menu conservés ; tests composant sur la liste attendue.

## 8. Plan d'implémentation

1. Inventaire entrées × routes (`robotNavigation.ts` × `robotPageRouting.ts`).
2. Arbitrage @09 sur « Monitoring en direct » (gate Jalon 1).
3. Retrait des items du menu (`robotNavigation.ts`, `IconSidebar.tsx`).
4. Tests composant navigation ; insight §10 ; index US-AGENTS.

## 9. Tests obligatoires

- **Composant** : liste des items de menu conforme à l'inventaire figé §5 ; absence de badge « à venir ».
- **Non-régression** : navigation existante (pages réelles accessibles), semi-E2E.
- **Pas de gate WF dédiée** : validation @09 en gate Jalon 1 (avec les points d'arbitrage §13 du dossier de gate).

## 10. Livrables attendus

- `robotNavigation.ts` / `IconSidebar.tsx` épurés ; inventaire figé documenté ; tests composant ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] Menu conforme à l'arbitrage @09 (P4) ; aucune entrée sans page dédiée ; **0 badge « à venir »**.
- [ ] Routes inchangées (grep `robotPageRouting.ts`) ; tests composant verts ; CI verte au head PR ; insight §10 consigné.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, verdict @09 P4, insight §10. (US non implémentée à ce stade — cadrage validé en gate Jalon 1.)

## 13. Risques et rollback

- **Risque** : retrait trop large (perte d'accès à une page utile) → inventaire figé §5 validé en gate.
- **Risque** : « Monitoring en direct » retiré puis absent au Jalon 4 → recommandation de le conserver jusqu'au Jalon 4.
- **Rollback** : revert (retrait d'items réversible, aucune migration).
