import { LocalLLMAdapter } from '../../services/adapters/LocalLLMAdapter';
import { LLMProvider } from '../../types';
import { generateContentStream } from '../../services/lmStudioService';

jest.mock('../../services/lmStudioService', () => ({
  generateContentStream: jest.fn(),
}));

describe('LocalLLMAdapter terminal error contract', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('returns a structured terminal error when local streaming fails', async () => {
    (generateContentStream as jest.Mock).mockImplementation(async function* () {
      throw new Error('LMStudio stream error [timeout] {"timeoutMs":600000}: LMStudio request timeout exceeded after 600000ms');
    });

    const adapter = new LocalLLMAdapter(LLMProvider.LMStudio, {
      endpoint: 'http://localhost:1234',
      model: 'local-model',
    });

    const response = await adapter.complete({
      messages: [],
      functions: [],
      systemPrompt: 'system',
    });

    expect(response).toEqual(
      expect.objectContaining({
        content: '',
        finishReason: 'error',
        terminalError: expect.objectContaining({
          code: 'timeout',
          retryable: false,
          provider: LLMProvider.LMStudio,
          model: 'local-model',
        }),
      }),
    );
  });

  it('extracts a hello_test tool call from a strict local protocol response', async () => {
    (generateContentStream as jest.Mock).mockImplementation(async function* () {
      yield {
        response: {
          text: '<tool_call>{"name":"hello_test","arguments":{"name":"Sylvain"}}</tool_call>',
        },
      };
    });

    const adapter = new LocalLLMAdapter(LLMProvider.LMStudio, {
      endpoint: 'http://localhost:1234',
      model: 'local-model',
    });

    const response = await adapter.complete({
      messages: [],
      functions: [
        {
          id: 'tool-hello',
          name: 'hello_test',
          description: 'Greets the named user',
          inputSchema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
            },
            required: ['name'],
          },
          isEnabled: true,
        },
      ],
      systemPrompt: 'system',
    });

    expect(response.finishReason).toBe('tool_calls');
    expect(response.parseTrace).toEqual(
      expect.objectContaining({
        status: 'tool_call',
        strategy: 'xml',
      }),
    );
    expect(response.toolCalls).toEqual([
      expect.objectContaining({
        name: 'hello_test',
        arguments: { name: 'Sylvain' },
      }),
    ]);
  });

  it('extracts a web_search_py tool call from a strict local protocol response', async () => {
    (generateContentStream as jest.Mock).mockImplementation(async function* () {
      yield {
        response: {
          text: '<tool_call>{"name":"web_search_py","arguments":{"query":"meteo paris demain","language":"fr"}}</tool_call>',
        },
      };
    });

    const adapter = new LocalLLMAdapter(LLMProvider.LMStudio, {
      endpoint: 'http://localhost:1234',
      model: 'local-model',
    });

    const response = await adapter.complete({
      messages: [],
      functions: [
        {
          id: 'tool-web',
          name: 'web_search_py',
          description: 'Searches the web',
          inputSchema: {
            type: 'object',
            properties: {
              query: { type: 'string' },
              language: { type: 'string' },
            },
            required: ['query'],
          },
          isEnabled: true,
        },
      ],
      systemPrompt: 'system',
    });

    expect(response.finishReason).toBe('tool_calls');
    expect(response.toolCalls).toEqual([
      expect.objectContaining({
        name: 'web_search_py',
        arguments: { query: 'meteo paris demain', language: 'fr' },
      }),
    ]);
  });

  it('returns a typed terminal error when the model emits a malformed tool_call block', async () => {
    (generateContentStream as jest.Mock).mockImplementation(async function* () {
      yield {
        response: {
          text: '<tool_call>{"name":"web_search_py","arguments":</tool_call>',
        },
      };
    });

    const adapter = new LocalLLMAdapter(LLMProvider.LMStudio, {
      endpoint: 'http://localhost:1234',
      model: 'local-model',
    });

    const response = await adapter.complete({
      messages: [],
      functions: [],
      systemPrompt: 'system',
    });

    expect(response.finishReason).toBe('error');
    expect(response.terminalError).toEqual(
      expect.objectContaining({
        code: 'invalid_tool_call',
        model: 'local-model',
      }),
    );
  });
});
describe('LocalLLMAdapter — US-SEC-06 règle locaux (loopback strict, sans clé)', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('refuse à la construction un endpoint non loopback (jamais d’appel direct externe)', () => {
    expect(() => new LocalLLMAdapter(LLMProvider.LMStudio, { endpoint: 'http://evil.com:1234', model: 'm' })).toThrow(
      /Endpoint local invalide/,
    );
    expect(() => new LocalLLMAdapter(LLMProvider.LMStudio, { endpoint: 'http://localhost.evil.com:1234', model: 'm' })).toThrow(
      /Endpoint local invalide/,
    );
    expect(() => new LocalLLMAdapter(LLMProvider.LMStudio, { endpoint: 'file:///etc/passwd', model: 'm' })).toThrow(
      /Endpoint local invalide/,
    );
    expect(() => new LocalLLMAdapter(LLMProvider.LMStudio, { endpoint: 'http://user:pass@localhost:1234', model: 'm' })).toThrow(
      /credential/i,
    );
    expect(() => new LocalLLMAdapter(LLMProvider.LMStudio, { endpoint: 'http://localhost', model: 'm' })).toThrow(/Port/);
  });

  it('accepte les endpoints loopback valides (localhost / 127.0.0.1 / [::1] + port)', () => {
    expect(() => new LocalLLMAdapter(LLMProvider.LMStudio, { endpoint: 'http://localhost:1234', model: 'm' })).not.toThrow();
    expect(() => new LocalLLMAdapter(LLMProvider.LMStudio, { endpoint: 'http://127.0.0.1:1234', model: 'm' })).not.toThrow();
    expect(() => new LocalLLMAdapter(LLMProvider.LMStudio, { endpoint: 'http://[::1]:11434', model: 'm' })).not.toThrow();
  });

  it('ne transmet JAMAIS de credential (apiKey) à l’appel local — 7e argument undefined', async () => {
    (generateContentStream as jest.Mock).mockImplementation(async function* () {
      yield { response: { text: 'ok' } };
    });

    const adapter = new LocalLLMAdapter(LLMProvider.LMStudio, {
      endpoint: 'http://localhost:1234',
      model: 'local-model',
      authToken: 'jwt-session-token',
    });

    await adapter.complete({ messages: [], functions: [], systemPrompt: 'system' });

    expect(generateContentStream).toHaveBeenCalledTimes(1);
    const callArgs = (generateContentStream as jest.Mock).mock.calls[0];
    expect(callArgs[0]).toBe('http://localhost:1234');
    // US-SEC-06 : pas de clé sur un appel local (position 7 = apiKey)
    expect(callArgs[6]).toBeUndefined();
    // le JWT de session n'est transmis qu'au proxy backend (position 8)
    expect(callArgs[7]).toBe('jwt-session-token');
  });
});
