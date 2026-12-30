# Cas d'usage 3 — Un webhook entrant qui déclenche un workflow

**Durée estimée** : ~10 min. **Statut : À VÉRIFIER** — scénario non exécuté de bout en bout à date ; des **preuves E2E partielles existent** (`Guides/Features/J10-RUNTIME/preuves/EZIM-G1-03/` : URL webhook copiée, test webhook répond 202).

## Résultat attendu

Un appel HTTP POST sur l'URL du webhook déclenche un run du workflow publié.

## Étapes

1. Créer un workflow simple (un agent suffit) et le **publier**.
2. Ajouter un node **trigger webhook** (robot Tim) : une **URL copiable** est générée.
3. **Armer** le trigger.
4. Utiliser le **bouton de test** de la modale webhook : résultat attendu **HTTP 202** (run accepté).
5. Ou appeler l'URL depuis votre terminal :

```bash
curl -X POST https://votre-instance/api/j10/webhooks/<url-du-webhook> \
  -H "Content-Type: application/json" \
  -d '{"message": "declenchement manuel"}'
```

> **À VÉRIFIER** : chemin exact de l'URL webhook et en-têtes requis (signature `x-j10-signature` le cas échéant) — relever depuis l'URL copiée dans l'UI.

6. Vérifier le run créé dans **Monitoring Live** → onglet « Par node ».

## Ce qu'il faut savoir

- Le webhook doit appartenir à la **release publiée** (`trigger_not_in_release` sinon) et être **armé**.
- Les secrets de signature webhook sont stockés côté serveur (migration dédiée `014_j10_webhook_secrets`) — ne jamais les partager.
- En cas d'échec : voir [../depannage.md](../depannage.md) (workflow publié qui ne se lance pas).

## Voir aussi

- [../fonctionnalites/declencheurs-tim.md](../fonctionnalites/declencheurs-tim.md)
- [../monitoring-live.md](../monitoring-live.md)
