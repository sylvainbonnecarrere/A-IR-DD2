/**
 * US-J9-09 — tests unitaires de la logique pure detach-on-edit
 * (`utils/llm/prototypeSync.ts`) : mark/reset/sync/diff + migration lecture
 * (instance sans `prototypeId`/`customizedFields` = comportement actuel).
 */

import {
  computeCustomizedFields,
  hasPrototypeLink,
  isFieldCustomized,
  llmParamField,
  markFieldCustomized,
  normalizeCustomizedFields,
  prototypeVersionOf,
  removeCustomizedField,
  resetFieldFromPrototype,
  snapshotPrototypeConfig,
  syncConfigWithPrototype,
} from '../../utils/llm/prototypeSync';

const prototype = {
  name: 'Assistant',
  role: 'assistant',
  model: 'gpt-5',
  llmProvider: 'openai',
  systemPrompt: 'Tu es utile.',
  capabilities: ['Chat'],
  llmExecutionConfig: { temperature: 0.7, maxTokens: 4096 },
  updated_at: '2026-12-03T10:00:00.000Z',
};

describe('US-J9-09 prototypeSync — migration lecture (rétrocompat)', () => {
  it('normalizeCustomizedFields : champ absent (undefined) = [] (comportement actuel)', () => {
    expect(normalizeCustomizedFields(undefined)).toEqual([]);
    expect(normalizeCustomizedFields(null)).toEqual([]);
    expect(normalizeCustomizedFields('model')).toEqual([]);
    expect(normalizeCustomizedFields(['model', 42, '', 'role'])).toEqual(['model', 'role']);
  });

  it('hasPrototypeLink : instance sans prototypeId = false (detach-on-edit inactif)', () => {
    expect(hasPrototypeLink(null)).toBe(false);
    expect(hasPrototypeLink({})).toBe(false);
    expect(hasPrototypeLink({ prototypeId: '' })).toBe(false);
    expect(hasPrototypeLink({ prototypeId: 'agent-1' })).toBe(true);
  });

  it('prototypeVersionOf : version = updated_at du prototype', () => {
    expect(prototypeVersionOf(prototype)).toBe('2026-12-03T10:00:00.000Z');
    expect(prototypeVersionOf({})).toBeUndefined();
    expect(prototypeVersionOf(null)).toBeUndefined();
  });
});

describe('US-J9-09 prototypeSync — mark / is / remove customizedFields', () => {
  it('markFieldCustomized : ajoute une fois (dédupliqué, ordre stable)', () => {
    expect(markFieldCustomized(undefined, 'model')).toEqual(['model']);
    expect(markFieldCustomized(['model'], 'model')).toEqual(['model']);
    expect(markFieldCustomized(['model'], llmParamField('temperature'))).toEqual(['model', 'llmExecutionConfig.temperature']);
  });

  it('isFieldCustomized / removeCustomizedField', () => {
    const fields = ['model', llmParamField('temperature')];
    expect(isFieldCustomized(fields, 'model')).toBe(true);
    expect(isFieldCustomized(fields, llmParamField('maxTokens'))).toBe(false);
    expect(isFieldCustomized(undefined, 'model')).toBe(false);
    expect(removeCustomizedField(fields, 'model')).toEqual([llmParamField('temperature')]);
    expect(removeCustomizedField(fields, 'inconnu')).toEqual(fields);
  });
});

describe('US-J9-09 prototypeSync — computeCustomizedFields (diff instance vs prototype)', () => {
  it('aucun diff = []', () => {
    const instanceConfig = {
      role: 'assistant',
      model: 'gpt-5',
      llmProvider: 'openai',
      systemPrompt: 'Tu es utile.',
      capabilities: ['Chat'],
      llmExecutionConfig: { temperature: 0.7, maxTokens: 4096 },
    };
    expect(computeCustomizedFields(instanceConfig, prototype)).toEqual([]);
  });

  it('diff top-level + paramètre LLM', () => {
    const instanceConfig = {
      role: 'assistant',
      model: 'gpt-5-mini', // modifié
      llmProvider: 'openai',
      systemPrompt: 'Tu es utile.',
      capabilities: ['Chat'],
      llmExecutionConfig: { temperature: 0.2, maxTokens: 4096 }, // temperature modifiée
    };
    expect(computeCustomizedFields(instanceConfig, prototype)).toEqual(['model', llmParamField('temperature')]);
  });

  it('sans prototype = []', () => {
    expect(computeCustomizedFields({ model: 'x' }, null)).toEqual([]);
  });
});

describe('US-J9-09 prototypeSync — resetFieldFromPrototype', () => {
  it('reset d’un champ top-level selon le prototype', () => {
    const instanceConfig = { model: 'gpt-5-mini', systemPrompt: 'Tu es utile.' };
    const reset = resetFieldFromPrototype(instanceConfig, prototype, 'model');
    expect(reset.model).toBe('gpt-5');
    expect(reset.systemPrompt).toBe('Tu es utile.');
  });

  it('reset d’un paramètre LLM : restaure la valeur du prototype', () => {
    const instanceConfig = { llmExecutionConfig: { temperature: 0.2, maxTokens: 4096 } };
    const reset = resetFieldFromPrototype(instanceConfig, prototype, llmParamField('temperature'));
    expect(reset.llmExecutionConfig).toEqual({ temperature: 0.7, maxTokens: 4096 });
  });

  it('reset d’un paramètre absent du prototype : supprimé (retombe sur le défaut descripteur)', () => {
    const instanceConfig = { llmExecutionConfig: { temperature: 0.2, reasoningEffort: 'high' } };
    const reset = resetFieldFromPrototype(instanceConfig, prototype, llmParamField('reasoningEffort'));
    expect(reset.llmExecutionConfig).toEqual({ temperature: 0.2 });
  });

  it('ne mute pas la config d’entrée (copy-on-write)', () => {
    const instanceConfig = { model: 'gpt-5-mini', llmExecutionConfig: { temperature: 0.2 } };
    resetFieldFromPrototype(instanceConfig, prototype, 'model');
    expect(instanceConfig.model).toBe('gpt-5-mini');
    expect(instanceConfig.llmExecutionConfig.temperature).toBe(0.2);
  });
});

describe('US-J9-09 prototypeSync — syncConfigWithPrototype (« Synchroniser avec le prototype »)', () => {
  it('copie tous les champs du prototype, vide customizedFields, fige prototypeVersion, conserve le runtime', () => {
    const instanceConfig = {
      model: 'gpt-5-mini',
      systemPrompt: 'Modifié.',
      llmExecutionConfig: { temperature: 0.2 },
      position: { x: 10, y: 20 },
      logs: [{ type: 'chat' }],
    };
    const result = syncConfigWithPrototype(instanceConfig, prototype);
    expect(result.customizedFields).toEqual([]);
    expect(result.prototypeVersion).toBe('2026-12-03T10:00:00.000Z');
    expect(result.config.model).toBe('gpt-5');
    expect(result.config.systemPrompt).toBe('Tu es utile.');
    expect(result.config.llmExecutionConfig).toEqual({ temperature: 0.7, maxTokens: 4096 });
    // sections runtime conservées
    expect(result.config.position).toEqual({ x: 10, y: 20 });
    expect(result.config.logs).toEqual([{ type: 'chat' }]);
    // copie profonde : modifier l’instance ne touche pas le prototype
    (result.config.llmExecutionConfig as Record<string, unknown>).temperature = 0.9;
    expect((prototype.llmExecutionConfig as Record<string, unknown>).temperature).toBe(0.7);
  });

  it('prototype supprimé (null) : l’instance CONSERVE sa config autonome (copy-on-write, reste exécutable)', () => {
    const result = syncConfigWithPrototype({ model: 'gpt-5', position: { x: 0, y: 0 } }, null);
    expect(result.config.model).toBe('gpt-5');
    expect(result.prototypeVersion).toBeUndefined();
    expect(result.customizedFields).toEqual([]);
  });
});

describe('US-J9-09 prototypeSync — snapshotPrototypeConfig (copy-on-write à l’instanciation)', () => {
  it('snapshot complet et autonome du prototype', () => {
    const snapshot = snapshotPrototypeConfig(prototype, { x: 1, y: 2 });
    expect(snapshot.model).toBe('gpt-5');
    expect(snapshot.llmExecutionConfig).toEqual({ temperature: 0.7, maxTokens: 4096 });
    expect(snapshot.position).toEqual({ x: 1, y: 2 });
    expect(snapshot.links).toEqual([]);
    // copie profonde : le prototype peut évoluer sans casser l’instance
    (snapshot.llmExecutionConfig as Record<string, unknown>).temperature = 0.1;
    expect((prototype.llmExecutionConfig as Record<string, unknown>).temperature).toBe(0.7);
  });
});
