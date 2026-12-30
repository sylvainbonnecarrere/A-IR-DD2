# Installation

Trois parcours, du plus simple au plus complet. **Parcours B à exécuter sur une installation propre** : le résultat et la durée seront notés ici après exécution (@08 ou propriétaire) — en attendant, les étapes sont vérifiées contre la configuration du dépôt au 2026-12-30 et marquées « À VÉRIFIER » quand elles n'ont pas été rejouées.

## Parcours A — Essayer en une commande

**Bientôt.** L'installation en une commande (`docker compose up` avec MongoDB, backend, frontend, secrets générés au premier lancement, ports liés à `127.0.0.1`, profil « démo » sans socket Docker) est un **objectif planifié** — US à ouvrir dans le backlog. En attendant, utiliser le parcours B.

## Parcours B — Poste de développement pas à pas

### Prérequis (avec commande de vérification)

| Prérequis | Version | Vérification |
|---|---|---|
| Node.js | **24.22.1 exact** (pinné `.nvmrc`, `.node-version`, `engines`) | `node -v` → `v24.22.1` |
| Docker | avec Compose | `docker compose version` |
| Python | 3.11+ | `python --version` |
| Git | — | `git --version` |

**Windows (PowerShell, nvm-windows)** — ouvrir un shell Node 24 avant toute installation :

```powershell
. .\scripts\Enter-NodeVersionShell.ps1 -Version 24.22.1
```

**macOS / Linux** — avec `nvm` : `nvm use` (lit `.nvmrc`).

### 1. Cloner et installer les dépendances

```bash
git clone https://github.com/sylvainbonnecarrere/A-IR-DD2.git && cd A-IR-DD2
npm ci
cd backend && npm ci && cd ..
```

**Résultat attendu** : installation sans erreur. **Erreur probable** : `Cannot find module` au démarrage → refaire `npm ci` (voir [depannage.md](depannage.md)).

### 2. Configurer l'environnement et les secrets

```bash
cp backend/.env.example backend/.env
cd backend && node scripts/generate-secrets.js && cd ..
```

Puis renseigner dans `backend/.env` au minimum : `MONGO_USER`, `MONGO_PASSWORD`, `MONGODB_URI` (mêmes credentials), `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `ENCRYPTION_KEY`, `JWT_EXPIRATION` (ex. `1h`).

**Résultat attendu** : `backend/.env` créé avec des secrets générés. **À VÉRIFIER** : sortie exacte du script `generate-secrets.js` sur votre OS.

> Ancien `.env` : renommer `JWT_REFRESH_SECRET` → `REFRESH_TOKEN_SECRET` et `JWT_EXPIRY` → `JWT_EXPIRATION`.

### 3. Démarrer MongoDB

```bash
cd backend/docker && docker compose --env-file ../.env up -d && cd ../..
```

**Résultat attendu** : conteneur MongoDB `up`. Vérification : `docker compose ps` dans `backend/docker`.

### 4. Installer les dépendances Python (fonctions natives)

```bash
python -m pip install -r backend/python/requirements.txt
```

(`python3` selon votre OS.)

### 5. Démarrer le backend et le frontend (deux terminaux)

```bash
npm --prefix backend run dev     # terminal 1 → http://localhost:3001
npm run dev                      # terminal 2 → http://127.0.0.1:4000
```

**Erreur probable** : `EADDRINUSE` port 3001 → voir [depannage.md](depannage.md).

### 6. Vérification finale

```bash
# Liveness
curl http://localhost:3001/api/health
# Readiness (HTTP 200 seulement si MongoDB connecté + worker de runs actif)
curl http://localhost:3001/api/health/ready
```

**Résultat attendu** : `/api/health` répond ; `/api/health/ready` renvoie **HTTP 200**. Si 503 : MongoDB non connecté ou worker non démarré (vérifié `backend/src/server.ts:227-246`).

### 7. Premier compte

Ouvrir `http://127.0.0.1:4000` et créer un compte. En dev local, le bootstrap utilise `DEV_TEST_USER_EMAIL` (défaut `test@example.com`) et `DEV_TEST_USER_PASSWORD` (**requis** pour le login local) — ne jamais committer de mot de passe partagé.

**À VÉRIFIER** : parcours B complet à rejouer sur installation propre — noter ici la date, l'exécuteur et la **durée** constatée.

## Parcours C — Production

Renvoi vers les runbooks ops de la documentation technique (`Guides/`, dossiers runbook J10 : egress, gateway, déploiement) — **non recopiés ici** pour éviter la duplication. Points d'entrée : gateway Docker dédiée (socket Unix, backend jamais dans le groupe docker), variables d'environnement root-owned, readiness 503 tant que MongoDB + epoch gateway + worker ne sont pas prêts.

> **À VÉRIFIER** : chemins exacts des runbooks après le rangement `Guides/` (phase P5) — mettre à jour les liens à ce moment-là.
