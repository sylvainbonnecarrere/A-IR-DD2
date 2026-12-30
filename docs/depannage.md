# Dépannage

Erreurs réelles rencontrées sur ce projet, avec leur correction. Vérifié dans le code et les guides au 2026-12-30.

## `EADDRINUSE` — port 3001 déjà utilisé

**Symptôme** : le backend ne démarre pas, erreur `EADDRINUSE` sur le port 3001.
**Cause** : un autre processus Node backend tourne déjà.
**Correction** (Windows PowerShell, vérifié dans l'ancien guide d'installation) :

```powershell
Get-NetTCPConnection -LocalPort 3001 -State Listen
Get-CimInstance Win32_Process -Filter "ProcessId = <PID>" | Select-Object ProcessId, CommandLine
Stop-Process -Id <PID>
```

## `Cannot find module '<dep>'` après un `git pull`

**Symptôme** : le backend ou le frontend ne démarre plus après un pull qui a modifié `package.json` / `package-lock.json`.
**Cause** : les dépendances installées ne correspondent plus au lockfile.
**Correction** : relancer `npm ci` dans le package concerné (racine et/ou `backend/`) **avant** de redémarrer. Sous npm < 11 : `npx --yes npm@11 ci --no-audit --no-fund`.

## Ancien `dist` servi après un changement de configuration

**Symptôme** : un changement de config (ex. header CSP) n'apparaît pas.
**Cause** : la config Vite est chargée **au démarrage** ; un serveur non redémarré sert l'ancienne config. En mode prod (`npm start` = `backend/dist` compilé), c'est l'ancien build qui est servi.
**Correction** : tuer les processus node (vite + backend) et relancer. En prod : `npm run build` dans `backend/` **avant** de relancer.

## MongoDB trop ancien

**Symptôme** : le backend refuse de démarrer ou échoue à l'initialisation.
**Cause** : version de MongoDB inférieure au requis (MongoDB 6).
**Correction** : utiliser l'image Docker fournie (`backend/docker/docker-compose.yml`) qui épingle la version supportée. Vérifié : le bandeau Monitoring Live signale explicitement « Runtime bloqué — Mongo < 7.0 » quand applicable (note d'impact Jalon 4).

## `RUNTIME_NOT_WIRED` — activation refusée

**Symptôme** : l'activation ou le run est refusé avec le code `RUNTIME_NOT_WIRED`.
**Cause** : `J10_EFFECT_HANDLERS` n'est pas `wired` dans `backend/.env` (vérifié : code présent dans `backend/src/application/workflows/selectWorkflow.usecase.ts` et `backend/src/routes/j10WorkflowDeployments.routes.ts`).
**Correction** : passer `J10_EFFECT_HANDLERS=wired` dans `backend/.env`, définir `J10_STORAGE_ROOT` vers un dossier accessible en écriture, redémarrer le backend. Voir [modes-execution.md](modes-execution.md).

## Le workflow publié ne se lance pas

**Symptôme** : le workflow est publié mais rien ne s'exécute.
**Causes possibles** (comportement du scheduler, vérifié dans les US J10) :
- aucun trigger armé (`trigger_disarmed`) ;
- trigger armé sur un workflow non publié (`deployment_not_active`) ;
- trigger absent de la release publiée (`trigger_not_in_release`).
**Correction** : vérifier sur la carte que le workflow est **publié** ET que le node trigger est **armé** (vert). Voir [fonctionnalites/declencheurs-tim.md](fonctionnalites/declencheurs-tim.md).

## Le backend répond 503 sur `/api/health/ready`

**Symptôme** : liveness `/api/health` répond mais readiness `/api/health/ready` renvoie 503.
**Cause** (vérifié `backend/src/server.ts:246`) : MongoDB non connecté ou worker de runs non démarré.
**Correction** : vérifier que MongoDB tourne (`docker compose ps` dans `backend/docker`) et consulter les logs du backend.

---

> **À VÉRIFIER** : cette page sera enrichie au fil des retours utilisateurs. Toute nouvelle erreur rencontrée doit y être ajoutée avec sa correction (règle de gouvernance documentation).
