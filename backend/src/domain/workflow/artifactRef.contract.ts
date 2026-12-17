import { z } from 'zod';

export const ARTIFACT_DESTINATION_VALUES = ['run', 'workspace', 'catalog'] as const;
export const ArtifactDestinationSchema = z.enum(ARTIFACT_DESTINATION_VALUES);
export const ArtifactSha256Schema = z.string().regex(/^[a-f\d]{64}$/i, 'sha256 must be a SHA-256 hex digest');
export const ArtifactRunIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'runId must be a MongoDB ObjectId');

export function isNormalizedArtifactPath(value: string): boolean {
  if (value.length === 0 || value.length > 1024 || value.trim() !== value) return false;
  if (value.includes('\0') || value.includes('\\') || value.includes('%')) return false;
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value) || value.endsWith('/')) return false;
  const segments = value.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export const ArtifactPathSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine(isNormalizedArtifactPath, 'path must be a normalized relative path without traversal or encoding');

export const ArtifactRefSchema = z
  .object({
    path: ArtifactPathSchema,
    sha256: ArtifactSha256Schema,
    mimeType: z.string().trim().min(1).max(160).optional(),
    kind: z.string().trim().min(1).max(80),
    size: z.number().int().min(0).optional(),
    runId: ArtifactRunIdSchema.optional(),
    publishedAt: z.string().datetime().optional(),
    destination: ArtifactDestinationSchema.optional(),
  })
  .strict();

export type ArtifactRef = z.infer<typeof ArtifactRefSchema>;
export type ArtifactDestination = z.infer<typeof ArtifactDestinationSchema>;

export const LegacyArtifactRefSchema = z
  .object({
    relativePath: ArtifactPathSchema,
    sha256: ArtifactSha256Schema,
    contentType: z.string().trim().min(1).max(160),
    sizeBytes: z.number().int().min(0),
  })
  .strict();

export type LegacyArtifactRef = z.infer<typeof LegacyArtifactRefSchema>;

export const CompatibleArtifactRefSchema = z
  .object({
    path: ArtifactPathSchema.optional(),
    sha256: ArtifactSha256Schema,
    mimeType: z.string().trim().min(1).max(160).optional(),
    kind: z.string().trim().min(1).max(80).optional(),
    size: z.number().int().min(0).optional(),
    runId: ArtifactRunIdSchema.optional(),
    publishedAt: z.string().datetime().optional(),
    destination: ArtifactDestinationSchema.optional(),
    relativePath: ArtifactPathSchema.optional(),
    contentType: z.string().trim().min(1).max(160).optional(),
    sizeBytes: z.number().int().min(0).optional(),
  })
  .strict()
  .superRefine((ref, ctx) => {
    const canonical = ref.path !== undefined && ref.kind !== undefined;
    const legacy = ref.relativePath !== undefined && ref.contentType !== undefined && ref.sizeBytes !== undefined;
    if (!canonical && !legacy) {
      ctx.addIssue({ code: 'custom', message: 'ArtifactRef requires path+kind or relativePath+contentType+sizeBytes' });
    }
    if (ref.path !== undefined && ref.relativePath !== undefined && ref.path !== ref.relativePath) {
      ctx.addIssue({ code: 'custom', path: ['relativePath'], message: 'relativePath must match path' });
    }
    if (ref.mimeType !== undefined && ref.contentType !== undefined && ref.mimeType !== ref.contentType) {
      ctx.addIssue({ code: 'custom', path: ['contentType'], message: 'contentType must match mimeType' });
    }
    if (ref.size !== undefined && ref.sizeBytes !== undefined && ref.size !== ref.sizeBytes) {
      ctx.addIssue({ code: 'custom', path: ['sizeBytes'], message: 'sizeBytes must match size' });
    }
  });

export type CompatibleArtifactRef = z.infer<typeof CompatibleArtifactRefSchema>;

export function inferArtifactKind(path: string, mimeType?: string): string {
  const lowerPath = path.toLowerCase();
  const lowerMime = mimeType?.toLowerCase() ?? '';
  if (lowerMime.includes('json') || lowerPath.endsWith('.json')) return 'json';
  if (lowerPath.endsWith('.log') || lowerMime.startsWith('text/')) return 'log';
  return 'file';
}

export function getArtifactPath(ref: CompatibleArtifactRef): string {
  const path = ref.path ?? ref.relativePath;
  if (path === undefined) throw new Error('ArtifactRef path is required');
  return path;
}

export function getArtifactMimeType(ref: CompatibleArtifactRef): string | undefined {
  return ref.mimeType ?? ref.contentType;
}

export function getArtifactSize(ref: CompatibleArtifactRef): number | undefined {
  return ref.size ?? ref.sizeBytes;
}

export function toCanonicalArtifactRef(ref: CompatibleArtifactRef): ArtifactRef {
  const path = getArtifactPath(ref);
  const mimeType = getArtifactMimeType(ref);
  return ArtifactRefSchema.parse({
    path,
    sha256: ref.sha256,
    ...(mimeType !== undefined ? { mimeType } : {}),
    kind: ref.kind ?? inferArtifactKind(path, mimeType),
    ...(getArtifactSize(ref) !== undefined ? { size: getArtifactSize(ref) } : {}),
    ...(ref.runId !== undefined ? { runId: ref.runId } : {}),
    ...(ref.publishedAt !== undefined ? { publishedAt: ref.publishedAt } : {}),
    ...(ref.destination !== undefined ? { destination: ref.destination } : {}),
  });
}

export function toCompatibleArtifactRef(ref: CompatibleArtifactRef): CompatibleArtifactRef {
  const canonical = toCanonicalArtifactRef(ref);
  const size = getArtifactSize(canonical);
  return CompatibleArtifactRefSchema.parse({
    ...canonical,
    relativePath: canonical.path,
    ...(canonical.mimeType !== undefined ? { contentType: canonical.mimeType } : {}),
    ...(size !== undefined ? { sizeBytes: size } : {}),
  });
}
