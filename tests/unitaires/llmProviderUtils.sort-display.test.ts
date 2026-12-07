import { sortLLMConfigsForDisplay } from '../../utils/llmProviderUtils';

describe('sortLLMConfigsForDisplay (QA 2026-12-07)', () => {
  it('cloud d\u2019abord par ordre alphabétique FR, puis locaux en bas', () => {
    const configs = [
      { provider: 'LLM local (on premise)' }, // local
      { provider: 'Gemini' },
      { provider: 'Anthropic' },
      { provider: 'Grok' },
    ];
    const sorted = sortLLMConfigsForDisplay(configs).map((c) => c.provider);
    expect(sorted).toEqual(['Anthropic', 'Gemini', 'Grok', 'LLM local (on premise)']);
  });

  it('tri insensible à la casse et local reconnu indépendamment de la casse', () => {
    const configs = [{ provider: 'zhipu' }, { provider: 'glm' }, { provider: 'llm LOCAL (on premise)' }];
    expect(sortLLMConfigsForDisplay(configs).map((c) => c.provider)).toEqual(['glm', 'zhipu', 'llm LOCAL (on premise)']);
  });

  it('ne mute pas le tableau d\u2019entrée', () => {
    const configs = [{ provider: 'Gemini' }, { provider: 'Anthropic' }];
    sortLLMConfigsForDisplay(configs);
    expect(configs.map((c) => c.provider)).toEqual(['Gemini', 'Anthropic']);
  });
});
