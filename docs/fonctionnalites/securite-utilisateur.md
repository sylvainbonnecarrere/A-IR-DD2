# Sécurité pour l'utilisateur : où vont les clés, ce que voit le navigateur

## À quoi ça sert

Savoir exactement ce qui quitte votre navigateur et ce qui n'en sort jamais, pour utiliser la plateforme en confiance.

## Ce que le navigateur ne voit jamais

- **Vos clés API providers** : chiffrées AES-256-GCM au repos, coffre en **écriture seule** côté serveur ; `CredentialVaultService` est le seul déchiffreur. Seule une empreinte masquée (≤ 4 caractères) est renvoyée.
- **Le contenu des appels LLM cloud** : ils passent par le proxy backend `POST /api/llm/completions` (SSE) — le navigateur ne parle jamais directement aux providers cloud.
- **Les aperçus JSON I/O bruts** : caviardés et tronqués **côté backend** avant envoi (contrat zero-secret) — remplacés par `[REDACTED]` si sensibles.

## Ce que le navigateur fait

- Appelle les **modèles locaux** (LMStudio/Ollama) **sans clé**, uniquement sur URL loopback validées.
- En mode **invité** : secrets en `sessionStorage` (effacés à la fermeture de l'onglet) ; jamais de secret en `localStorage` (gate CI dédiée).
- Reçoit des réponses **assainies** : rendu markdown/HTML sanitizé (DOMPurify), CSP en Report-Only avec endpoint de rapport.

## Règles à respecter de votre côté

- Ne jamais coller de clé API dans un node, un prompt ou un fichier partagé — utilisez le coffre.
- Ne jamais mettre de clé dans le `.env` racine ni dans `vite.config.ts`.
- En mode invité, fermez l'onglet : les secrets invités sont effacés au `pagehide`.

## Limites assumées (transparence)

- JWT de session stocké côté navigateur (`localStorage`) et CSP en **Report-Only** à date : le chantier de durcissement (cookie HttpOnly, CSP bloquante) est **prioritaire avant toute nouveauté COM/MCP** (arbitrage propriétaire, audit §4.3). En usage local sur votre poste, le risque est maîtrisé ; ne pas exposer l'instance sur un serveur public en l'état.
- Routes de modèles locaux en `optionalAuth` : acceptable en local, à ne pas exposer sur serveur public (variable `LOCAL_ENDPOINTS_REQUIRE_AUTH` prévue en mode `dedicated`).

## Voir aussi

- [llm-providers-cles-coffre.md](llm-providers-cles-coffre.md) — le coffre en pratique
- [medias-memoire-sauvegarde.md](medias-memoire-sauvegarde.md) — invité vs authentifié
- [../depannage.md](../depannage.md)
