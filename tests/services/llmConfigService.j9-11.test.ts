/**
 * US-J9-11 — `upsertLLMConfig` cesse d'envoyer `capabilities` dans le payload :
 * - mode API : le POST /api/llm-configs ne contient plus la clé `capabilities`
 * - mode guest : l'objet persisté en sessionStorage ne contient plus la clé non plus
 */
import { upsertLLMConfig } from '../../services/llmConfigService';
import { GUEST_STORAGE_KEYS } from '../../utils/guestDataUtils';

const API_OPTIONS = { useApi: true, token: 'tok' };
const GUEST_OPTIONS = { useApi: false };

describe('US-J9-11 — upsertLLMConfig sans capabilities (API)', () => {
  afterEach(() => {
    delete (global as { fetch?: unknown }).fetch;
  });

  it('le body du POST /api/llm-configs ne contient pas la clé `capabilities`', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'c1', provider: 'Anthropic', enabled: true, hasApiKey: false }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await upsertLLMConfig('Anthropic', { enabled: true }, API_OPTIONS);

    const postCall = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/api/llm-configs') && init?.method === 'POST');
    expect(postCall).toBeDefined();
    const body = JSON.parse(String(postCall?.[1]?.body));
    expect(body).toMatchObject({ provider: 'Anthropic', enabled: true });
    expect(body).not.toHaveProperty('capabilities');
  });
});

describe('US-J9-11 — upsertLLMConfig sans capabilities (guest / sessionStorage)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it("l'objet persisté en sessionStorage ne contient pas la clé `capabilities`", async () => {
    await upsertLLMConfig('OpenAI', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST_OPTIONS);

    const raw = sessionStorage.getItem(GUEST_STORAGE_KEYS.LLM_CONFIGS);
    expect(raw).not.toBeNull();
    const stored = JSON.parse(raw as string);
    expect(stored).toHaveLength(1);
    expect(stored[0].provider).toBe('OpenAI');
    expect(stored[0]).not.toHaveProperty('capabilities');
    // le reste du contrat guest est intact
    expect(stored[0].apiKey).toBe('guest-test-key-placeholder');
    expect(stored[0].hasApiKey).toBe(true);
  });
});
