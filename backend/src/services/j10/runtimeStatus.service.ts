import mongoose from 'mongoose';

import { logger } from '../logger';

import { isJ10EffectHandlersWired } from './effectHandlersWiring';

import { probeJ10StorageRootWritable } from './runWorkspace';

import { resolveJ10WorkerMode, type J10WorkerMode } from './workerMode';

/**
 * US-EZIM-G1-04 (Gate 1) — statut global du runtime J10, LECTURE SEULE.
 *
 * Agrège l'état RÉEL du process courant pour l'indicateur UI
 * (`GET /api/j10/runtime/status`) :
 * - `effectHandlers` : `stub` | `wired` — même source que le garde d'activation
 *   (`isJ10EffectHandlersWired`, US-J10-21 C1) et que `runtimeWired` exposé par
 *   `GET /api/j10/workflows/:id/deployments` : les deux indicateurs ne peuvent
 *   jamais se contredire (invariant « jamais de run simulé présenté comme réel ») ;
 * - `workerMode` : `embedded` | `dedicated` (`resolveJ10WorkerMode`) ;
 * - `storageWritable` : sonde d'écriture sur `config.j10.storageRoot` via
 *   `probeJ10StorageRootWritable` (résolveur confiné `runWorkspace.ts` — guard
 *   US-J10-18 : aucun `fs.*` dans `services/j10/` hors de ce module) ; booléen
 *   seul — le chemin, potentiellement absolu, n'est JAMAIS exposé ;
 * - `mongoVersion` : version du serveur MongoDB connecté (null si injoignable).
 *
 * Labels (contrat US) :
 * - `Simulation` : handlers stub — aucune automatisation réelle ne tourne ;
 * - `Runtime prêt` : wired + stockage writable + Mongo joignable au-dessus du
 *   seuil du mode actif (voir `resolveJ10MongoMinimumMajor`) ;
 * - `Runtime bloqué` : wired mais prérequis manquants — `causes` porte des codes
 *   courts SANS secret ni chemin absolu.
 *
 * Seuil Mongo dépendant du mode (aligné sur le CLI `runtime:check`,
 * `backend/scripts/runtime/runtime-utils.cjs` — incohérence corrigée le
 * 2026-12-29, cf. `guides/FEATURES/J10-RUNTIME/erreurs/2026-12-29-...`) :
 * - `dedicated` (prod) : **>= 7.0 requis** (prérequis Gate 0, fail-closed) ;
 * - `embedded` (local/dev) : **>= 6.0 requis** — la stack locale du projet est
 *   épinglée à `mongo:6.0` (`backend/docker/docker-compose.yml`), aucun code
 *   J10 n'utilise de fonctionnalité spécifique à Mongo >= 7.
 *
 * Les sondes ne lèvent jamais : une sonde KO dégrade le statut (200
 * `Runtime bloqué`), elle ne produit pas de 500.
 */

export type J10RuntimeEffectHandlers = 'stub' | 'wired';

export type J10RuntimeStatusCode = 'simulation' | 'ready' | 'blocked';

export type J10RuntimeStatusLabel = 'Simulation' | 'Runtime prêt' | 'Runtime bloqué';

/** Causes courtes stable côté contrat — consommées par l'UI (i18n), sans secret. */
export type J10RuntimeBlockedCause = 'STORAGE_NOT_WRITABLE' | 'MONGO_UNREACHABLE' | 'MONGO_VERSION_UNSUPPORTED';

export interface J10RuntimeStatus {
  effectHandlers: J10RuntimeEffectHandlers;
  workerMode: J10WorkerMode;
  storageWritable: boolean;
  mongoVersion: string | null;
  /** Seuil majeur effectivement appliqué (7 en prod/dedicated, 6 en local/embedded) — exposé pour l'UI, sans secret. */
  mongoMinimumMajor: number;
  runtimeReady: boolean;
  status: J10RuntimeStatusCode;
  label: J10RuntimeStatusLabel;
  causes: J10RuntimeBlockedCause[];
}

/** Prérequis Mongo du runtime réel en PRODUCTION (`dedicated`) — Gate 0 : `runtime:check` exige >= 7.0, fail-closed. */
export const J10_MONGO_MINIMUM_MAJOR_PROD = 7;

/** Prérequis Mongo en LOCAL (`embedded`) : la stack dev du projet est épinglée à mongo:6.0 (docker-compose). */
export const J10_MONGO_MINIMUM_MAJOR_LOCAL = 6;

/** Alias historique conservé (seuil prod) — préférer `resolveJ10MongoMinimumMajor`. */
export const J10_MONGO_MINIMUM_MAJOR = J10_MONGO_MINIMUM_MAJOR_PROD;

/** Seuil majeur applicable selon le mode worker (prod = dedicated, cf. CLI `runtime:check`). */
export function resolveJ10MongoMinimumMajor(workerMode: J10WorkerMode): number {
  return workerMode === 'dedicated' ? J10_MONGO_MINIMUM_MAJOR_PROD : J10_MONGO_MINIMUM_MAJOR_LOCAL;
}

export interface J10RuntimeStatusDeps {
  /** Défaut : flag de câblage du process (même source que le garde 422 RUNTIME_NOT_WIRED). */
  isWired?: () => boolean;
  /** Défaut : `resolveJ10WorkerMode` (env courant). */
  workerMode?: () => J10WorkerMode;
  /** Défaut : `probeJ10StorageRootWritable` (résolveur confiné `runWorkspace.ts`, guard US-J10-18). */
  probeStorageWritable?: () => Promise<boolean>;
  /** Défaut : `serverInfo()` sur la connexion mongoose courante (null si injoignable). */
  probeMongoVersion?: () => Promise<string | null>;
  /** Défaut : `resolveJ10MongoMinimumMajor(workerMode)` (7 en dedicated/prod, 6 en embedded/local). */
  mongoMinimumMajor?: number;
}

async function defaultProbeMongoVersion(): Promise<string | null> {
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      return null;
    }
    const info = (await mongoose.connection.db.admin().serverInfo()) as { version?: unknown };
    return typeof info.version === 'string' && info.version.length > 0 ? info.version : null;
  } catch {
    return null;
  }
}

function majorOf(version: string | null): number | null {
  if (!version) return null;
  const major = Number.parseInt(version.split('.')[0] ?? '', 10);
  return Number.isFinite(major) ? major : null;
}

export async function getJ10RuntimeStatus(deps: J10RuntimeStatusDeps = {}): Promise<J10RuntimeStatus> {
  const isWired = deps.isWired ?? isJ10EffectHandlersWired;
  const resolveWorkerMode = deps.workerMode ?? resolveJ10WorkerMode;
  const probeStorageWritable = deps.probeStorageWritable ?? probeJ10StorageRootWritable;
  const probeMongoVersion = deps.probeMongoVersion ?? defaultProbeMongoVersion;

  const wired = isWired();
  const effectHandlers: J10RuntimeEffectHandlers = wired ? 'wired' : 'stub';
  const workerMode = resolveWorkerMode();
  const mongoMinimumMajor = deps.mongoMinimumMajor ?? resolveJ10MongoMinimumMajor(workerMode);

  const [storageWritable, mongoVersion] = await Promise.all([probeStorageWritable(), probeMongoVersion()]);

  if (!wired) {
    return {
      effectHandlers,
      workerMode,
      storageWritable,
      mongoVersion,
      mongoMinimumMajor,
      runtimeReady: false,
      status: 'simulation',
      label: 'Simulation',
      causes: [],
    };
  }

  const causes: J10RuntimeBlockedCause[] = [];
  if (!storageWritable) {
    causes.push('STORAGE_NOT_WRITABLE');
  }
  const mongoMajor = majorOf(mongoVersion);
  if (mongoMajor === null) {
    causes.push('MONGO_UNREACHABLE');
  } else if (mongoMajor < mongoMinimumMajor) {
    causes.push('MONGO_VERSION_UNSUPPORTED');
  }

  const runtimeReady = causes.length === 0;
  if (!runtimeReady) {
    logger.warn('[J10 runtime status] runtime câblé mais prérequis manquants', { causes: causes.join(',') });
  }

  return {
    effectHandlers,
    workerMode,
    storageWritable,
    mongoVersion,
    mongoMinimumMajor,
    runtimeReady,
    status: runtimeReady ? 'ready' : 'blocked',
    label: runtimeReady ? 'Runtime prêt' : 'Runtime bloqué',
    causes,
  };
}
