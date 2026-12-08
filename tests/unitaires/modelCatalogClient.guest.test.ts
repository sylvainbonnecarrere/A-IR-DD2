import { fetchModelCatalog } from '../../services/llm/modelCatalogClient';
import { __resetBackendReachabilityForTests, noteBackendNetworkError } from '../../utils/backendReachability';

const AUTH_KEY = 'auth_data_v1';

describe('fetchModelCatalog — repli invité / backend down (QA wave 6)', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetBackendReachabilityForTests();
  });
  afterEach(() => __resetBackendReachabilityForTests());

  it('sans session (guest) : AUCUNE requête, catalogue vide (pas de 401 console)', async () => {
    const fetchSpy = jest.fn();
    const catalog = await fetchModelCatalog({ fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(catalog.models).toEqual([]);
    expect(catalog.aliases).toEqual([]);
  });

  it('backend down : aucune requête non plus', async () => {
    localStorage.setItem(AUTH_KEY, JSON.stringify({ user: { id: 'u' }, accessToken: 'tok', refreshToken: 'rt' }));
    noteBackendNetworkError();
    const fetchSpy = jest.fn();
    const catalog = await fetchModelCatalog({ fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(catalog.models).toEqual([]);
  });

  it('avec session : la requête part bien (régression)', async () => {
    localStorage.setItem(AUTH_KEY, JSON.stringify({ user: { id: 'u' }, accessToken: 'tok', refreshToken: 'rt' }));
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ models: [], aliases: [], generatedAt: '2026-12-08T00:00:00.000Z' }),
    });
    await fetchModelCatalog({ fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
