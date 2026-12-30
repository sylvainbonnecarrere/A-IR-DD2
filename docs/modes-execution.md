# Les 3 modes d'exécution

A-IR-DD2 peut exécuter les workflows dans **trois modes**, configurés côté backend (`backend/.env`, variables `J10_EFFECT_HANDLERS`, `J10_WORKER_MODE`, `J10_STORAGE_ROOT` — vérifié dans `backend/.env.example` au 2026-12-30).

## 1. Démonstration (`stub`)

- **Ce que c'est** : aucun effet réel n'est exécuté. Le runtime est en mode `stub` (`J10_EFFECT_HANDLERS=stub`).
- **Pour qui** : découvrir l'interface, dessiner des workflows, sans risque.
- **À savoir** : en mode `stub`, un run **échoue au lieu de simuler** — rien n'est présenté comme une exécution réelle.

## 2. Local réel (`wired` + worker embedded)

- **Ce que c'est** : exécution réelle sur votre machine. `J10_EFFECT_HANDLERS=wired`, `J10_WORKER_MODE=embedded`, `J10_STORAGE_ROOT` pointant vers un dossier accessible en écriture.
- **Pour qui** : usage quotidien sur son poste, avec modèles cloud (clés dans le coffre chiffré côté serveur) ou modèles locaux (LMStudio/Ollama, appelés sans clé en loopback).
- **À savoir** : c'est le mode recommandé pour développer et tester chez soi.

## 3. Production (worker dédié + egress contrôlé)

- **Ce que c'est** : exécution sur un worker dédié, avec sortie réseau contrôlée (egress) et gateway Docker dédiée.
- **Pour qui** : déploiement sur serveur.
- **À savoir** : voir les runbooks ops dans `Guides/` (documentation technique) — non recopiés ici. Des variables de sécurité supplémentaires s'appliquent en mode `dedicated` (chantier sécurité en cours).

## Comment savoir dans quel mode je suis ?

L'application affiche un **badge de runtime** : « Simulation / Runtime prêt / Runtime bloqué » (composant `J10RuntimeStatusBadge.tsx`, vérifié dans le code au 2026-12-30). En cas de blocage, un toast rouge explique la cause et pointe vers Monitoring Live.

> **À VÉRIFIER** : libellés exacts du badge dans votre version — relever sur l'écran et corriger cette page si besoin.
