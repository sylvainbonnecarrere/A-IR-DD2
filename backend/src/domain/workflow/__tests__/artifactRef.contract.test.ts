import {
  ArtifactRefSchema,
  CompatibleArtifactRefSchema,
  getArtifactPath,
  toCanonicalArtifactRef,
  toCompatibleArtifactRef,
} from '../artifactRef.contract';

const SHA256 = 'a'.repeat(64);
const RUN_ID = '64b2f0c1a2b3c4d5e6f70801';

describe('ArtifactRef contract', () => {
  it('serializes the canonical contract without adding optional fields', () => {
    const ref = { path: 'output/result.json', sha256: SHA256, kind: 'json' };
    const parsed = ArtifactRefSchema.parse(ref);
    expect(parsed).toEqual(ref);
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(ref));
    expect(parsed.mimeType).toBeUndefined();
    expect(parsed.size).toBeUndefined();
    expect(parsed.destination).toBeUndefined();
  });

  it('accepts every destination and publication metadata', () => {
    const ref = ArtifactRefSchema.parse({
      path: 'output/artifacts/hash.json',
      sha256: SHA256,
      mimeType: 'application/json',
      kind: 'json',
      size: 12,
      runId: RUN_ID,
      publishedAt: '2026-12-17T10:00:00.000Z',
      destination: 'catalog',
    });
    expect(ref.destination).toBe('catalog');
    expect(ref.publishedAt).toBe('2026-12-17T10:00:00.000Z');
  });

  it.each([
    '../escape',
    'output/../../escape',
    'output//result.json',
    'output/./result.json',
    'output/%2e%2e/escape',
    'output/%252e%252e/escape',
    '/tmp/absolute',
    'C:\\temp\\absolute',
    'output\\result.json',
    'output/result.json/',
  ])('rejects non-normalized or encoded path %s', (path) => {
    expect(ArtifactRefSchema.safeParse({ path, sha256: SHA256, kind: 'file' }).success).toBe(false);
  });

  it('reads legacy refs and maps them to the canonical contract', () => {
    const legacy = {
      relativePath: 'output/legacy.json',
      sha256: SHA256,
      contentType: 'application/json',
      sizeBytes: 12,
    };
    expect(CompatibleArtifactRefSchema.parse(legacy)).toEqual(legacy);
    expect(getArtifactPath(legacy)).toBe('output/legacy.json');
    expect(toCanonicalArtifactRef(legacy)).toEqual({
      path: 'output/legacy.json',
      sha256: SHA256,
      mimeType: 'application/json',
      kind: 'json',
      size: 12,
    });
  });

  it('keeps matching legacy aliases additive and rejects divergent aliases', () => {
    const canonical = toCanonicalArtifactRef({
      path: 'output/result.json',
      sha256: SHA256,
      mimeType: 'application/json',
      kind: 'json',
      size: 12,
      destination: 'run',
    });
    const compatible = toCompatibleArtifactRef(canonical);
    expect(compatible).toMatchObject({
      path: 'output/result.json',
      relativePath: 'output/result.json',
      mimeType: 'application/json',
      contentType: 'application/json',
      size: 12,
      sizeBytes: 12,
    });
    expect(CompatibleArtifactRefSchema.safeParse({ ...compatible, relativePath: 'output/other.json' }).success).toBe(false);
  });
});
