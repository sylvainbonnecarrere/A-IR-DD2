# Déclencheurs (TIM) : CRON, webhooks, armé / désarmé

## À quoi ça sert

Lancer vos workflows automatiquement : planification **CRON**, **webhooks** entrants, événements — via le robot **Tim**.

## Comment faire

### CRON

1. Ajouter un node **trigger** sur la carte (robot Tim).
2. Ouvrir la modale de création (« Modifier le trigger », `j10_trigger_edit_modal_title`) et définir la planification CRON (ex. toutes les 15 minutes, fuseau `Europe/Paris`).
3. **Armer** le trigger (bouton « Armer » — node vert) ; « Désarmer » le met en pause (node rouge).

### Webhook

1. Créer le trigger webhook : une **URL copiable** est générée.
2. Tester avec le **bouton de test** (réponse 202 attendue — preuves E2E existantes dans `Guides/Features/J10-RUNTIME/preuves/EZIM-G1-03/` : URL copiée, test webhook 202).

## Ce qu'il faut savoir

- **Publié + au moins un trigger armé** : c'est cette combinaison qui automatise. Un workflow publié sans trigger armé **ne se lance jamais** — et un trigger armé sur un workflow non publié non plus.
- Le scheduler refuse explicitement avec des codes parlants : `deployment_not_active`, `trigger_disarmed`, `trigger_not_in_release` (voir [../depannage.md](../depannage.md)).
- Un trigger doit appartenir à la **release publiée** pour déclencher (`trigger_not_in_release` sinon).
- Preuves E2E réutilisables : CRON armé avec prochain lancement, CRON désarmé après premier run, URL webhook copiée, test webhook 202 (`preuves/EZIM-G1-03/`).
- **Ligne d'état dérivée « Publié · triggers armés »** (audit §4.2, validé propriétaire) : indicateur d'affichage à venir — aucun nouvel état persisté.

## Voir aussi

- [cycle-de-vie-publication.md](cycle-de-vie-publication.md) — publier
- [../cas-usage/](../cas-usage/) — scénarios CRON et webhook
