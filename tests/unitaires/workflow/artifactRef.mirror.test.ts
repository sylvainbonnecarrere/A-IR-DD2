import { readFileSync } from 'fs';
import path from 'path';

describe('ArtifactRef mirror parity', () => {
  it('keeps the front contract byte-identical to the backend contract', () => {
    const root = path.resolve(__dirname, '../../..');
    const backend = readFileSync(path.join(root, 'backend/src/domain/workflow/artifactRef.contract.ts'), 'utf8');
    const frontend = readFileSync(path.join(root, 'types/workflow/artifactRef.contract.ts'), 'utf8');
    expect(frontend).toBe(backend);
  });
});
