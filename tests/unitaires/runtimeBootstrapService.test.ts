import apiClient from '../../utils/apiClient';
import * as localLLMProfileService from '../../services/localLLMProfileService';
import {
  loadAuthenticatedRuntimeBootstrap,
  resetRuntimeBootstrapLoadCacheForTests,
  type CredentialStatusItem,
} from '../../services/runtimeBootstrapService';

jest.mock('../../utils/apiClient', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

jest.mock('../../services/localLLMProfileService', () => ({
  __esModule: true,
  getAllProfiles: jest.fn(),
}));

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve;
    reject = innerReject;
  });

  return { promise, resolve, reject };
}

describe('runtimeBootstrapService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetRuntimeBootstrapLoadCacheForTests();
  });

  test('deduplicates concurrent authenticated bootstrap loads for the same token and calls /credentials/status (write-only, no apiKey)', async () => {
    const statusesDeferred = createDeferred<{ data: CredentialStatusItem[] }>();
    const profilesDeferred = createDeferred<Array<{ id: string; name: string; provider: string; endpoint: string }>>();

    jest.spyOn(apiClient, 'get').mockImplementationOnce(() => statusesDeferred.promise as never);
    jest.spyOn(localLLMProfileService, 'getAllProfiles').mockImplementationOnce(() => profilesDeferred.promise as never);

    const firstLoadPromise = loadAuthenticatedRuntimeBootstrap('shared-token');
    const secondLoadPromise = loadAuthenticatedRuntimeBootstrap('shared-token');

    expect(apiClient.get).toHaveBeenCalledTimes(1);
    expect(apiClient.get).toHaveBeenCalledWith(
      '/api/llm/credentials/status',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer shared-token' }),
      }),
    );
    expect(localLLMProfileService.getAllProfiles).toHaveBeenCalledTimes(1);

    statusesDeferred.resolve({
      data: [{ provider: 'OpenAI', hasKey: true, maskedHint: 'sk-…aaaa', isValid: true, capabilities: ['chat'] }],
    });
    profilesDeferred.resolve([{ id: 'profile-1', name: 'Local profile', provider: 'ollama', endpoint: 'http://127.0.0.1:11434' }]);

    const [firstState, secondState] = await Promise.all([firstLoadPromise, secondLoadPromise]);

    expect(firstState).toEqual(secondState);
    expect(firstState.llmApiKeys).toHaveLength(1);
    expect(firstState.llmApiKeys?.[0]).toMatchObject({
      provider: 'OpenAI',
      hasApiKey: true,
      enabled: true,
      maskedHint: 'sk-…aaaa',
      isValid: true,
      // J8-SEC / US-SEC-05 : capabilities serveur mappées vers l'enum front LLMCapability
      capabilities: { Chat: true },
      serverCapabilities: ['chat'],
    });
    expect(firstState.llmApiKeys?.[0].apiKey).toBeUndefined();
    expect(firstState.runtimeLLMConfigs.find((config) => config.provider === 'OpenAI')?.hasApiKey).toBe(true);
    expect(firstState.runtimeLLMConfigs.find((config) => config.provider === 'OpenAI')?.apiKey).toBeFalsy();
    expect(firstState.localLLMProfiles).toHaveLength(1);
  });

  test('returns an empty key list when the status endpoint answers a non-array payload', async () => {
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: {} } as never);
    jest.spyOn(localLLMProfileService, 'getAllProfiles').mockResolvedValueOnce([]);

    const state = await loadAuthenticatedRuntimeBootstrap('token-non-array');

    expect(state.llmApiKeys).toEqual([]);
  });
});
