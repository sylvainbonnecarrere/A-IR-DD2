/**
 * QA 2026-12-03 — régression : le boot authentifié doit conserver le toggle `enabled`
 * du provider (lu dans /api/llm/credentials/status) quand il fusionne les statuts dans
 * les configs runtime — sinon tous les toggles des paramètres LLM apparaissent OFF.
 */
import { buildRuntimeConfigsFromApiKeys } from '../../services/runtimeConfigRepository';
import { LLMProvider } from '../../types';

describe('QA 2026-12-03 — buildRuntimeConfigsFromApiKeys conserve enabled', () => {
  it('enabled:true du statut → config runtime enabled:true', () => {
    const configs = buildRuntimeConfigsFromApiKeys([{ provider: LLMProvider.OpenAI, enabled: true, hasApiKey: true }]);
    const openai = configs.find((c) => c.provider === LLMProvider.OpenAI);
    expect(openai?.enabled).toBe(true);
    expect(openai?.hasApiKey).toBe(true);
  });

  it('enabled:false du statut → config runtime enabled:false (pas de fallback hasKey)', () => {
    const configs = buildRuntimeConfigsFromApiKeys([{ provider: LLMProvider.OpenAI, enabled: false, hasApiKey: true }]);
    const openai = configs.find((c) => c.provider === LLMProvider.OpenAI);
    expect(openai?.enabled).toBe(false);
    expect(openai?.hasApiKey).toBe(true);
  });
});
