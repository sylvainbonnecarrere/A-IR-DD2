/**
 * US-J9-21 — `isAgentProviderUnavailable` (fonction pure) :
 * un provider est indisponible si sa config est désactivée ou, pour un cloud,
 * sans clé (hasApiKey absent + apiKey vide/masquée). Jamais de substitution :
 * sans config connue (invité), on ne verrouille pas.
 */
import { isAgentProviderUnavailable } from '../../utils/llm/providerAvailability';
import type { LLMConfig, LLMProvider } from '../../types';

const cloud = (overrides: Partial<LLMConfig>): LLMConfig => ({
  provider: 'Anthropic' as LLMProvider,
  enabled: true,
  capabilities: {},
  ...overrides,
});

describe('isAgentProviderUnavailable (US-J9-21)', () => {
  it('provider désactivé (enabled=false) → indisponible', () => {
    expect(isAgentProviderUnavailable([cloud({ enabled: false, hasApiKey: true })], 'Anthropic')).toBe(true);
  });

  it('provider cloud activé mais sans clé vault (hasApiKey falsy, apiKey vide) → indisponible', () => {
    expect(isAgentProviderUnavailable([cloud({ enabled: true })], 'Anthropic')).toBe(true);
    expect(isAgentProviderUnavailable([cloud({ enabled: true, apiKey: '••••' })], 'Anthropic')).toBe(true);
  });

  it('provider cloud activé avec hasApiKey → disponible', () => {
    expect(isAgentProviderUnavailable([cloud({ enabled: true, hasApiKey: true })], 'Anthropic')).toBe(false);
  });

  it('provider cloud activé avec clé guest réelle (non masquée) → disponible', () => {
    expect(isAgentProviderUnavailable([cloud({ enabled: true, apiKey: 'sk-ant-abcdefgh' })], 'Anthropic')).toBe(false);
  });

  it('provider inconnu / liste vide (ex. invité non hydraté) → on ne verrouille PAS', () => {
    expect(isAgentProviderUnavailable([], 'Anthropic')).toBe(false);
    expect(isAgentProviderUnavailable(undefined, 'Anthropic')).toBe(false);
    expect(isAgentProviderUnavailable([cloud({})], 'OpenAI')).toBe(false);
  });

  it('provider local : seul enabled compte (pas de clé vault requise)', () => {
    const local = { provider: 'LLM local (on premise)' as LLMProvider, enabled: true, capabilities: {} };
    expect(isAgentProviderUnavailable([local], 'LLM local (on premise)')).toBe(false);
    expect(isAgentProviderUnavailable([{ ...local, enabled: false }], 'LLM local (on premise)')).toBe(true);
  });

  it('provider vide → disponible (rien à verrouiller)', () => {
    expect(isAgentProviderUnavailable([cloud({})], '')).toBe(false);
    expect(isAgentProviderUnavailable([cloud({})], null)).toBe(false);
  });
});
