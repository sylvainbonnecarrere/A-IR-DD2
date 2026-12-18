import { getJ10RuntimeStatus } from '../runtimeStatus.service';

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

  it('wired + Mongo < 7.0 → MONGO_VERSION_UNSUPPORTED', async () => {
    const status = await getJ10RuntimeStatus({
      isWired: () => true,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => true,
      probeMongoVersion: async () => '6.0.14',
    });

    expect(status.label).toBe('Runtime bloqué');
    expect(status.causes).toEqual(['MONGO_VERSION_UNSUPPORTED']);
    expect(status.mongoVersion).toBe('6.0.14');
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
