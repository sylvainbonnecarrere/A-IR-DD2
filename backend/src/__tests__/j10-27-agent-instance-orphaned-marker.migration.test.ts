import mongoose from 'mongoose';

import { markOrphanedAgentInstances } from '../migrations/015_agent_instance_orphaned_marker';
import { AgentInstance } from '../models/AgentInstance.model';

/**
 * US-J10-27 (insight-30 A4) — Migration 015 : marquage additif + idempotent des
 * instances orphelines (`snapshotStatus: 'orphaned'`). Tests sur MongoDB
 * standalone (connexion de test Jest, sans replica set — pas de transaction).
 *
 * Les documents sont seedés via le driver raw pour représenter les docs legacy
 * (prototypeId absent, null ou chaîne invalide) que Mongoose ne peut pas créer.
 */

type RawDoc = Record<string, unknown>;

function collection() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('MongoDB test connection unavailable');
  }
  return db.collection<RawDoc>('agent_instances');
}

async function readAllRaw(): Promise<RawDoc[]> {
  return collection().find({}).sort({ _id: 1 }).toArray();
}

describe('Migration 015 — marquage des instances orphelines (US-J10-27)', () => {
  const validPrototypeId = new mongoose.Types.ObjectId();

  beforeEach(async () => {
    // Isolation explicite : la collection est seedée en driver raw, hors cleanup
    // global Jest (qui ne connaît que les collections enregistrées par Mongoose).
    await collection().deleteMany({});
    // executionId unique requis : index unique du schéma AgentInstance (les docs
    // raw legacy n'en ont pas, d'où des valeurs explicites pour éviter E11000).
    await collection().insertMany([
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'legacy-sans-prototype',
        userId: new mongoose.Types.ObjectId(),
        executionId: 'exec-j1027-sans-prototype',
      },
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'legacy-prototype-id-invalide',
        userId: new mongoose.Types.ObjectId(),
        executionId: 'exec-j1027-id-invalide',
        prototypeId: 'not-an-object-id',
      },
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'legacy-prototype-null',
        userId: new mongoose.Types.ObjectId(),
        executionId: 'exec-j1027-prototype-null',
        prototypeId: null,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'instance-saine',
        userId: new mongoose.Types.ObjectId(),
        executionId: 'exec-j1027-saine',
        prototypeId: validPrototypeId,
        prototypeVersion: 'v1',
      },
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'deja-marquee',
        userId: new mongoose.Types.ObjectId(),
        executionId: 'exec-j1027-deja-marquee',
        snapshotStatus: 'orphaned',
      },
    ]);
  });

  it('marque les instances sans prototypeId valide et laisse les autres intactes', async () => {
    const summary = await markOrphanedAgentInstances(mongoose.connection.db!);

    expect(summary.collectionFound).toBe(true);
    // 4 candidats : sans prototypeId, prototypeId invalide (string), prototypeId null, déjà marquée
    expect(summary.candidates).toBe(4);
    expect(summary.marked).toBe(3);
    expect(summary.alreadyMarked).toBe(1);

    const docs = await readAllRaw();
    const byName = new Map(docs.map((doc) => [doc.name, doc]));

    expect(byName.get('legacy-sans-prototype')).toMatchObject({ snapshotStatus: 'orphaned' });
    expect(byName.get('legacy-prototype-id-invalide')).toMatchObject({ snapshotStatus: 'orphaned' });
    expect(byName.get('legacy-prototype-null')).toMatchObject({ snapshotStatus: 'orphaned' });
    expect(byName.get('deja-marquee')).toMatchObject({ snapshotStatus: 'orphaned' });

    // Instance saine : aucun marquage, prototypeId/version préservés
    expect(byName.get('instance-saine')).toMatchObject({ prototypeId: validPrototypeId, prototypeVersion: 'v1' });
    expect(byName.get('instance-saine')).not.toHaveProperty('snapshotStatus');
  });

  it('est idempotente : deux exécutions successives laissent un état identique', async () => {
    await markOrphanedAgentInstances(mongoose.connection.db!);
    const afterFirstRun = await readAllRaw();

    const second = await markOrphanedAgentInstances(mongoose.connection.db!);
    const afterSecondRun = await readAllRaw();

    expect(second.marked).toBe(0);
    expect(second.alreadyMarked).toBe(4);
    expect(afterSecondRun).toEqual(afterFirstRun);
  });

  it('ne perd aucune donnée : documents et champs métier préservés', async () => {
    const before = await readAllRaw();
    await markOrphanedAgentInstances(mongoose.connection.db!);
    const after = await readAllRaw();

    expect(after).toHaveLength(before.length);
    const beforeById = new Map(before.map((doc) => [String(doc._id), doc]));
    for (const doc of after) {
      const original = beforeById.get(String(doc._id));
      expect(original).toBeDefined();
      // Seuls _id, name, userId, prototypeId, prototypeVersion, snapshotStatus existent ;
      // tout champ autre que snapshotStatus doit être inchangé.
      const { snapshotStatus: _ignored, ...restAfter } = doc;
      const { snapshotStatus: _ignoredBefore, ...restBefore } = original!;
      expect(restAfter).toEqual(restBefore);
    }
  });

  it('round-trip Mongoose : le champ snapshotStatus est lu par le modèle', async () => {
    await markOrphanedAgentInstances(mongoose.connection.db!);

    const orphaned = await AgentInstance.find({ snapshotStatus: 'orphaned' }).lean();
    expect(orphaned.length).toBeGreaterThanOrEqual(4);
    for (const instance of orphaned) {
      expect(instance.snapshotStatus).toBe('orphaned');
    }

    const healthy = await AgentInstance.findOne({ name: 'instance-saine' }).lean();
    expect(healthy?.snapshotStatus).toBeUndefined();
  });

  it('sans collection agent_instances : summary collectionFound=false, aucune écriture', async () => {
    await collection().drop();

    const summary = await markOrphanedAgentInstances(mongoose.connection.db!);

    expect(summary).toEqual({ collectionFound: false, candidates: 0, marked: 0, alreadyMarked: 0 });
  });
});
