/**
 * US-J9-09 — migration lecture (rétrocompat) : `transformAgentInstanceForFrontend`
 * sur un document AgentInstance ANCIEN (sans `prototypeVersion` / `customizedFields`
 * / `llmExecutionConfig`) doit produire exactement le comportement actuel :
 * aucun champ ajouté, `configuration_json` sans clé `llmExecutionConfig`.
 * Document NOUVEAU : les champs detach-on-edit sont exposés (top-level + configuration_json).
 */

import { transformAgentInstanceForFrontend } from '../utils/transforms';
import type { SnapshotAgentInstanceDoc } from '../domain/workflow/workspaceSnapshot.contract';

const legacyInstance: SnapshotAgentInstanceDoc = {
  _id: '665f1e2b3c4d5e6f7a8b9c0d' as unknown as SnapshotAgentInstanceDoc['_id'],
  name: 'Agent legacy',
  role: 'assistant',
  llmProvider: 'openai',
  llmModel: 'gpt-4o-mini',
  systemPrompt: 'Tu es utile.',
  capabilities: ['Chat'],
  historyConfig: {},
  outputConfig: {},
  robotId: 'AR_001',
  position: { x: 10, y: 20 },
  prototypeId: '665f1e2b3c4d5e6f7a8b9c0e' as unknown as string,
} as SnapshotAgentInstanceDoc;

describe('US-J9-09 — transformAgentInstanceForFrontend (migration lecture)', () => {
  it('document legacy (sans prototypeVersion/customizedFields/llmExecutionConfig) = comportement actuel inchangé', () => {
    const dto = transformAgentInstanceForFrontend(legacyInstance) as Record<string, unknown>;

    expect(dto.id).toBe('665f1e2b3c4d5e6f7a8b9c0d');
    expect(dto.prototypeId).toBe('665f1e2b3c4d5e6f7a8b9c0e');
    // champs detach-on-edit ABSENTS (pas de valeur par défaut ajoutée)
    expect(dto.prototypeVersion).toBeUndefined();
    expect(dto.customizedFields).toBeUndefined();
    expect(dto.llmExecutionConfig).toBeUndefined();
    // configuration_json reconstruit comme avant, sans clé llmExecutionConfig
    const configurationJson = dto.configuration_json as Record<string, unknown>;
    expect(configurationJson.model).toBe('gpt-4o-mini');
    expect(configurationJson.llmProvider).toBe('openai');
    expect('llmExecutionConfig' in configurationJson).toBe(false);
  });

  it('document avec champs detach-on-edit : exposés top-level + dans configuration_json', () => {
    const modernInstance: SnapshotAgentInstanceDoc = {
      ...legacyInstance,
      prototypeVersion: '2026-12-03T10:00:00.000Z',
      customizedFields: ['model', 'llmExecutionConfig.temperature'],
      llmExecutionConfig: { temperature: 0.2 },
    };
    const dto = transformAgentInstanceForFrontend(modernInstance) as Record<string, unknown>;

    expect(dto.prototypeVersion).toBe('2026-12-03T10:00:00.000Z');
    expect(dto.customizedFields).toEqual(['model', 'llmExecutionConfig.temperature']);
    const configurationJson = dto.configuration_json as Record<string, unknown>;
    expect(configurationJson.llmExecutionConfig).toEqual({ temperature: 0.2 });
  });
});
