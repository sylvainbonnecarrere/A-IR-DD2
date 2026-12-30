# Glossaire

Vocabulaire de l'écran (libellés i18n vérifiés dans `i18n/fr.ts` au 2026-12-30), pas vocabulaire de code.

| Terme écran | Définition (une phrase) |
|---|---|
| **Atelier** | Mode d'utilisation interactif du workflow : on y dessine, lie et teste les agents (`j10_lifecycle_atelier: 'Atelier'`). |
| **Publication** | Action qui fige le workflow dans une version immuable (release) pour qu'il puisse être déclenché (`j10_status_publishing: 'Publication en cours'`). |
| **Publié** | État d'un workflow dont une release figée est active. |
| **Partiel** | État de publication où seulement une partie du workflow a été publiée (`published_partial`). |
| **Échec** | État où la publication a échoué (`publish_failed`). |
| **Inactif** | État d'un workflow désactivé (`disabled`) — plus rien ne se déclenche. |
| **Workflow Actuel** | Le workflow actuellement sélectionné à l'écran (bandeau « Workflow Actuel : <nom> »). **Le sélectionner ne le déploie pas.** |
| **Snapshot** | Version manuelle figée du workflow, créée à la demande (bouton « Snapshot », `j10_snapshot_create`) — ex. « Snapshot créé : v3 ». |
| **Historique des runs** | Liste des exécutions passées du workflow (`historyTitle: 'Historique des runs'`). |
| **Snapshots (versions)** | Panneau listant les versions figées du workflow (`snapshotsTitle: 'Snapshots (versions)'`). |
| **Run** | Une exécution du workflow (manuelle, planifiée ou webhook). |
| **Supervision** | Lecture détaillée d'un run : état par node, tokens, coût, erreurs (`supervisionLoading: 'Chargement de la supervision…'`). |
| **Rejouer à l'identique** | Relancer un run depuis la même release figée avec les mêmes entrées (nouveau runId) (`supervisionReplayIdentical`). |
| **Release (historique)** | La version figée à laquelle un run historique se réfère (`releaseBadgeHistorical: 'release {hash} (historique)'`). |
| **Trigger (déclencheur)** | Ce qui lance un workflow : planification CRON, webhook ou événement. |
| **Armé / Désarmé** | État d'un trigger : armé = il peut déclencher ; désarmé = il ne déclenche rien (boutons « Armer » / « Désarmer » sur le node trigger). |
| **Validation humaine** | Étape d'un run qui attend une approbation/refus humain avant de continuer (`waiting_human`). |
| **Mode Démonstration** | Mode d'exécution sans automatisation réelle (runtime `stub`). |
| **Mode Local réel** | Mode d'exécution réel sur votre machine, modèles cloud via le coffre de clés. |
| **Mode Production** | Mode d'exécution sur worker dédié avec egress contrôlé. |

## Règle d'or

> **Sélectionner un workflow ne le déploie pas.** Le bandeau « Workflow Actuel » indique seulement ce que vous éditez. Pour qu'un workflow se déclenche tout seul, il doit être **publié** ET avoir au moins un **trigger armé**.
