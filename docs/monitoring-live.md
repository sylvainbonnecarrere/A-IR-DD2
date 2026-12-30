# Monitoring Live (BOS)

Page de supervision temps réel des workflows, livrée au Jalon 4 (mergé sur `main` — vérifié dans le code au 2026-12-30 : `components/bos/BosMonitoringLivePage.tsx`).

## Accès

Route : **`/bos/monitoring-live?tab=overview|nodes`** (robot **Bos** → Monitoring Live). Le toast rouge « runtime bloqué » pointe vers `?tab=overview` (WF-12).

## Onglet 1 — « Vue d'ensemble » (`?tab=overview`, WF-11)

- Indicateurs globaux du workflow courant.
- Santé du runtime et prérequis — bandeau explicite « Runtime bloqué — Mongo < 7.0 » quand applicable.
- Historique des erreurs / logs avec **auteur lisible** (P8b).
- **Arrêt d'urgence** (kill switch) confiné sur cette page (P7) — testid `j10-kill-switch-toggle`.

## Onglet 2 — « Par node » (`?tab=nodes`, US-J10-E13)

- **Tableau filtrable par node** : type, statut (OK / À vérifier / En erreur), état de configuration, exécutions et inférences, **tokens et coût**, latence, erreurs.
- **Panneau latéral de détail** au clic sur une ligne.
- **Aperçu JSON des entrées/sorties (I/O)** par node (`components/bos/J10NodeIoPreview.tsx`) : **caviardé et tronqué côté backend avant sérialisation HTTP** — jamais de secret dans le navigateur (contrat zero-secret figé, arbitrage N). Plafonds actés : 16 Ko absolu / 4 Ko par I/O / 512 car. par champ / profondeur 5 / 50 clés / 20 éléments par tableau ; clés sensibles remplacées par `[REDACTED]` ; compteurs `truncated` / `redactions` (noms de clés uniquement).

## Ce qu'il faut savoir

- La supervision d'un run **historique** lit la **release figée** du run (badge « release {hash} (historique) ») — jamais le brouillon courant.
- **Rejouer à l'identique** : même release figée + mêmes entrées, nouveau runId.
- L'aperçu JSON I/O est une **vue expurgée** : les compteurs de caviardage/troncature sont visibles, les valeurs secrètes ne le sont jamais.
- Testids E2E : `j10-monitoring-live`, `j10-monitoring-tab-overview`, `j10-monitoring-tab-nodes`.

## Voir aussi

- [fonctionnalites/supervision-runs.md](fonctionnalites/supervision-runs.md) — lecture d'un run, validation humaine, replay
- [modes-execution.md](modes-execution.md) — comprendre le badge runtime
- [depannage.md](depannage.md) — workflow publié qui ne se lance pas

> **À VÉRIFIER** : captures d'écran de la page (phase P4, en pause à date) — emplacements à remplir dans `docs/assets/`.
