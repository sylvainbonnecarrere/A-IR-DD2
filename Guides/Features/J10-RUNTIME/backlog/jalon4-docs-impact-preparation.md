---
statut: préparation (aucun chantier lancé)
jalon: Jalon 4 (Monitoring Live) — impact documentation
propriétaire: @09
date: 2026-12-30
source: demande de l'agent J1-docs (PR #175 mergée `3acaccd`) — préparation seule, P0–P6 non exécutées
---

# Jalon 4 — Préparation de l'impact documentation (J1-docs)

## 1. Backlog J1-docs lu — état réel vérifié (2026-12-30)

`backlog/J1-docs/` (README + `j1-backlog-docs-readme.md` + 7 US P0–P6) relu après merge de PR #175.

**Incohérences relevées (à résoudre en P5, pas maintenant) :**

1. `backend/src/controllers/workflow.controller.ts:9-10` pointe `@see Guides/WIP/PLAN_CORRECTIF_PERSISTANCE_WORKFLOW.md` et `@see Guides/WIP/PERSISTANCES_ROUTES.md` — **`Guides/WIP/` n'existe pas dans le dépôt** → références mortes : soit mettre à jour les `@see`, soit archiver/créer via `git mv` en P5 (jamais de suppression).
2. `docs/` **n'existe pas encore** (P3 en pause, cohérent avec « étape 1 documentation en pause ») → les pages P3 seront à créer, pas mises à jour.
3. Chemin `tests/unitaires/descriptorCapabilities.test.ts` du tableau §4 : **présent et conforme** ✓.

## 2. Les 7 chemins protégés — vérifiés présents, impact Jalon 4

| Chemin | Existe | Impact Jalon 4 |
|---|---|---|
| `scripts/ci/guard-gateway-egress.mjs` | ✓ | aucun (pas de move Guides) |
| `scripts/ci/collect-ci-report.mjs` | ✓ | aucun |
| `tests/unitaires/descriptorCapabilities.test.ts` | ✓ | aucun |
| `components/workflow/J10RuntimePreparePanel.tsx` | ✓ | aucun (lien GATE-0 inchangé) |
| `scripts/audit-workflow-architecture.ts` | ✓ | aucun (exclusion `Guides/` inchangée) |
| `AGENTS.md` + `.vibe/` | ✓ | aucun (modifs additives uniquement si besoin) |
| `backend/src/controllers/workflow.controller.ts` | ✓ | aucun — mais ses `@see Guides/WIP/*` sont morts (voir §1.1) |

**Conclusion** : le Jalon 4 (nouvelle page BOS → Monitoring Live, pas de déplacement de fichiers `Guides/`) **n'impacte aucun des 7 chemins protégés**. Aucune mise à jour de référence requise pour le Jalon 4 lui-même.

## 3. Impact écrans Jalon 4 sur la doc (liste préparée, NON réalisée — P6 règle n°3)

Règle P6 n°3 : « Toute US qui change un écran met à jour la page `docs/` correspondante et signale la capture à refaire. »

**Pages `docs/` à CRÉER (P3, quand elle reprendra) :**
- `docs/monitoring-live.md` — BOS → Monitoring Live, **2 onglets** (US-J10-E07/E13), onglet 1 : indicateurs globaux 1 h/24 h/7 j, santé runtime (bandeau « Runtime bloqué — Mongo < 7.0 » **explicatif**), historique erreurs/logs auteur lisible (P8b), Arrêt d'urgence confiné (P7) ; onglet 2 : tableau par node + aperçu JSON I/O caviardé backend (P8, contrat zero-secret N figé par @02).

**Pages à METTRE À JOUR (si elles existent d'ici là) :**
- Page « Gérer les workflows » : retrait du bouton Arrêt d'urgence des cartes (confinement P7/O — il reste sur Monitoring Live) + état « Publié · triggers armés » (§4.2 validé).
- Page carte workflow : toast rouge avec **lien complet Monitoring Live** (WF-12).
- Menu latéral : renommage (US-J10-E07).

**Captures P4 à refaire** (`npm run docs:screenshots`) : Monitoring Live (2 onglets), Gestion (cartes sans arrêt d'urgence), carte workflow (toast rouge + lien), menu latéral renommé.

## 4. Recommandations (alimenteront la synthèse croisée après jalons + replay WF-01…WF-13)

1. Le prompt Jalon 4 intègre P6 n°3 : la PR Jalon 4 met à jour la page `docs/` si `docs/` existe, **sinon dépose un TODO référencé** dans cette note (pas de création de `docs/` tant que P3 est en pause — décision propriétaire).
2. Cohérence §4.2 (validé) : la doc Monitoring Live utilisera la ligne d'état dérivée « Publié · triggers armés » (zéro nouvel état persisté).
3. §4.3 (validé) : L1–L4 sécurité avant COM backend/MCP — Monitoring Live n'y contrevient pas (lecture seule + caviardage backend).
4. Après jalons + replay global WF-01…WF-13 : synthèse croisée (recommandations Jalon 4 + analyse gains partie 1) avant J11-MEDIAS, arbitrage @09.

## 5. Exécution

**Aucune phase P0–P6 lancée.** Aucune modification applicative. En attente de décision du propriétaire sur l'ordre de reprise après les jalons.

---

## TODO §2b — Jalon 4 implémenté (PR en cours, branche `vibe/jalon4-e07-e13-monitoring`)

**Règle P6 n°3 / prompt Jalon 4 §2b** : `docs/` n'existe pas (P3 en pause) →
**ne pas créer `docs/`**. TODO déposé ici à la place :

- [ ] **À reprendre quand P3 reprendra** : créer `docs/monitoring-live.md`
  (BOS → Monitoring Live, 2 onglets — US-J10-E07/E13) et mettre à jour les
  pages « Gérer les workflows » (retrait Arrêt d'urgence des cartes, P7/O) et
  carte workflow (toast rouge + lien WF-12).
- [ ] **Captures P4 à refaire** (`npm run docs:screenshots`) : Monitoring Live
  (2 onglets), Gestion (cartes sans arrêt d'urgence), carte workflow (toast
  rouge + lien), menu latéral renommé (`/bos/monitoring-live`).
- [ ] **7 chemins protégés** (backlog J1-docs §4) : **non impactés** par le
  Jalon 4 — vérifié, aucun déplacement de fichiers `Guides/`.
- [ ] Ne pas toucher aux `@see Guides/WIP/*` morts de
  `workflow.controller.ts` (résolu en P5, hors scope code Jalon 4).

Implémentation livrée : page Monitoring Live (2 onglets, onglet 1 complet),
WF-12 (lien toast rouge), confinement kill switch (P7/O), auteur lisible
(P8b). Contrat P8 (caviardage JSON I/O) : proposition soumise à @02 —
`Guides/Features/J10-RUNTIME/PROPOSITION-CONTRAT-P8-zero-secret-json-io.md`.

