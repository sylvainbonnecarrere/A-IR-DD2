export type ArtifactErrorCode =
  'PATH_ESCAPE' | 'ARTIFACT_NOT_FOUND' | 'ARTIFACT_HASH_MISMATCH' | 'ARTIFACT_TOO_LARGE' | 'WORKSPACE_NOT_FOUND';

export const ARTIFACT_ERROR_STATUS: Record<ArtifactErrorCode, number> = {
  PATH_ESCAPE: 400,
  ARTIFACT_NOT_FOUND: 404,
  ARTIFACT_HASH_MISMATCH: 409,
  ARTIFACT_TOO_LARGE: 413,
  WORKSPACE_NOT_FOUND: 404,
};

export class ArtifactError extends Error {
  readonly code: ArtifactErrorCode;

  constructor(code: ArtifactErrorCode, message: string) {
    super(message);
    this.name = 'ArtifactError';
    this.code = code;
  }
}

export class ArtifactNotFoundError extends ArtifactError {
  constructor(path: string) {
    super('ARTIFACT_NOT_FOUND', `Artifact not found: ${path}`);
    this.name = 'ArtifactNotFoundError';
  }
}

export class ArtifactHashMismatchError extends ArtifactError {
  constructor(path: string, expected: string, actual: string) {
    super('ARTIFACT_HASH_MISMATCH', `Artifact integrity check failed for ${path}: expected ${expected}, received ${actual}`);
    this.name = 'ArtifactHashMismatchError';
  }
}

export class ArtifactTooLargeError extends ArtifactError {
  constructor(path: string, size: number, maxSize: number) {
    super('ARTIFACT_TOO_LARGE', `Artifact ${path} exceeds the ${maxSize}-byte limit (${size} bytes)`);
    this.name = 'ArtifactTooLargeError';
  }
}

export class WorkspaceNotFoundError extends ArtifactError {
  constructor(workflowId: string) {
    super('WORKSPACE_NOT_FOUND', `Workspace not found for workflow ${workflowId}`);
    this.name = 'WorkspaceNotFoundError';
  }
}

export function isArtifactError(error: unknown): error is ArtifactError {
  return error instanceof ArtifactError;
}
