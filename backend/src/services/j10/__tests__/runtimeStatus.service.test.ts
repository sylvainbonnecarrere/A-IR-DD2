import { mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { getJ10RuntimeStatus } from '../runtimeStatus.service';
import { probeJ10StorageRootWritable } from '../runWorkspace';

/**
 * US-EZIM-G1-04 (Gate 1) — tests unitaires de l'agrégation du statut runtime
 * (`getJ10RuntimeStatus`) : les 3 labels du contrat (Simulation / Runtime prêt /
 * Runtime bloqué), les causes courtes sans secret, et les sondes KO qui dégradent
 * le statut sans jamais lever (pas de 500).
 */

describe('US-EZIM-G1-04 — getJ10RuntimeStatus (agrégation lecture seule)', () => {
  it('stub → « Simulation », runtimeReady false, aucune cause', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => false,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => '8.0.4',
    });

    expect(status.effectHandlers).toBe('stub');
    expect(status.workerMode).toBe('embedded');
    expect(status.status).toBe('simulation');
    expect(status.label).toBe('Simulation');
    expect(status.runtimeReady).toBe(false);
    expect(status.causes).toEqual([]);
    // Les sondes restent rapportées en mode stub (panneau « Préparer le runtime »).
    expect(status.storageWritable).toBe(true);
    expect(status.mongoVersion).toBe('8.0.4');
  });

  it('wired + prérequis OK → « Runtime prêt », runtimeReady true', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => '8.0.4',
    });

    expect(status.effectHandlers).toBe('wired');
    expect(status.status).toBe('ready');
    expect(status.label).toBe('Runtime prêt');
    expect(status.runtimeReady).toBe(true);
    expect(status.causes).toEqual([]);
  });

  it('wired + storage non writable → « Runtime bloqué » + STORAGE_NOT_WRITABLE (sans throw)', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'dedicated',
      probeStorageWritable: async () => false,
      probeMongoVersion: async () => '8.0.4',
    });

    expect(status.status).toBe('blocked');
    expect(status.label).toBe('Runtime bloqué');
    expect(status.runtimeReady).toBe(false);
    expect(status.causes).toEqual(['STORAGE_NOT_WRITABLE']);
    expect(status.workerMode).toBe('dedicated');
    expect(status.storageWritable).toBe(false);
  });

  it('wired + Mongo injoignable → MONGO_UNREACHABLE', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => null,
    });

    expect(status.label).toBe('Runtime bloqué');
    expect(status.runtimeReady).toBe(false);
    expect(status.causes).toEqual(['MONGO_UNREACHABLE']);
    expect(status.mongoVersion).toBeNull();
  });

  it('wired + embedded (local) + Mongo 6.x → « Runtime prêt » (stack locale épinglée mongo:6.0), seuil exposé = 6', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => '6.0.27',
    });

    expect(status.label).toBe('Runtime prêt');
    expect(status.runtimeReady).toBe(true);
    expect(status.causes).toEqual([]);
    expect(status.mongoVersion).toBe('6.0.27');
    expect(status.mongoMinimumMajor).toBe(6);
  });

  it('wired + embedded (local) + Mongo < 6.0 → MONGO_VERSION_UNSUPPORTED', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => '5.0.28',
    });

    expect(status.label).toBe('Runtime bloqué');
    expect(status.causes).toEqual(['MONGO_VERSION_UNSUPPORTED']);
    expect(status.mongoVersion).toBe('5.0.28');
    expect(status.mongoMinimumMajor).toBe(6);
  });

  it('wired + dedicated (prod) + Mongo 6.x → MONGO_VERSION_UNSUPPORTED (fail-closed prod : seuil 7.0 requis, inchangé)', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'dedicated',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => '6.0.27',
    });

    expect(status.label).toBe('Runtime bloqué');
    expect(status.runtimeReady).toBe(false);
    expect(status.causes).toEqual(['MONGO_VERSION_UNSUPPORTED']);
    expect(status.mongoVersion).toBe('6.0.27');
    expect(status.mongoMinimumMajor).toBe(7);
  });

  it('wired + dedicated (prod) + Mongo >= 7.0 → « Runtime prêt », seuil exposé = 7', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'dedicated',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => '8.0.4',
    });

    expect(status.label).toBe('Runtime prêt');
    expect(status.runtimeReady).toBe(true);
    expect(status.causes).toEqual([]);
    expect(status.mongoMinimumMajor).toBe(7);
  });

  it('wired + storage KO + Mongo KO → causes cumulées (ordre stable)', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => false,
      probeMongoVersion: async () => null,
    });

    expect(status.runtimeReady).toBe(false);
    expect(status.causes).toEqual(['STORAGE_NOT_WRITABLE', 'MONGO_UNREACHABLE']);
  });

  it('version Mongo non parsable → MONGO_UNREACHABLE (jamais de throw)', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => 'inconnue',
    });

    expect(status.causes).toEqual(['MONGO_UNREACHABLE']);
  });

  it('seuil Mongo parametrable (mongoMinimumMajor)', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => '6.0.14',
      mongoMinimumMajor: 6,
    });

    expect(status.runtimeReady).toBe(true);
    expect(status.label).toBe('Runtime prêt');
  });
});

describe('US-EZIM-G1-04 — probeJ10StorageRootWritable (sonde du résolveur confiné)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'j10-g104-probe-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('racine writable → true (lecture seule : aucun fichier créé)', async () => {
    const before = readdirSync(dir);
    await expect(probeJ10StorageRootWritable(dir)).resolves.toBe(true);
    expect(readdirSync(dir)).toEqual(before);
  });

  it('chemin inexistant → false (sans throw)', async () => {
    await expect(probeJ10StorageRootWritable(path.join(dir, 'inexistant'))).resolves.toBe(false);
  });
});
