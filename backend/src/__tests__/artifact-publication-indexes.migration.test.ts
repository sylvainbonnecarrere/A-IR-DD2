import { ensureArtifactPublicationIndexes } from '../migrations/013_artifact_publication_indexes';
import { ArtifactPublication } from '../models/ArtifactPublication.model';

describe('Migration 013 — index ArtifactPublication', () => {
  it('crée de façon idempotente les index uniques de déduplication sans migrer de données', async () => {
    const first = await ensureArtifactPublicationIndexes();
    const second = await ensureArtifactPublicationIndexes();
    const indexes = await ArtifactPublication.listIndexes();

    expect(first).toEqual(second);
    expect(first.collection).toBe('artifact_publications');
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'uq_artifact_publication_owner_workflow_hash', unique: true }),
        expect.objectContaining({ name: 'uq_artifact_publication_owner_workflow_path', unique: true }),
        expect.objectContaining({ name: 'idx_artifact_publication_owner_workflow_published' }),
      ]),
    );
    expect(await ArtifactPublication.countDocuments()).toBe(0);
  });
});
