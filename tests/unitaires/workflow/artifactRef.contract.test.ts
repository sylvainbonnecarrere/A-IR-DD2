import {
  ArtifactRefSchema,
  CompatibleArtifactRefSchema,
  getArtifactPath,
  toCanonicalArtifactRef,
} from '../../../types/workflow/artifactRef.contract';

const SHA256 = 'b'.repeat(64);

describe('ArtifactRef front mirror', () => {
  it('validates canonical and legacy refs with the same semantics', () => {
    const canonical = { path: 'output/result.json', sha256: SHA256, kind: 'json', destination: 'run' as const };
    expect(ArtifactRefSchema.parse(canonical)).toEqual(canonical);
    const legacy = {
      relativePath: 'output/legacy.json',
      sha256: SHA256,
      contentType: 'application/json',
      sizeBytes: 4,
    };
    expect(CompatibleArtifactRefSchema.parse(legacy)).toEqual(legacy);
    expect(getArtifactPath(legacy)).toBe('output/legacy.json');
    expect(toCanonicalArtifactRef(legacy)).toMatchObject({ path: 'output/legacy.json', kind: 'json', size: 4 });
  });

  it.each(['../escape', 'output//result.json', 'output/%252e%252e/escape', '/tmp/absolute'])('rejects unsafe path %s', (path) => {
    expect(ArtifactRefSchema.safeParse({ path, sha256: SHA256, kind: 'file' }).success).toBe(false);
  });
});
