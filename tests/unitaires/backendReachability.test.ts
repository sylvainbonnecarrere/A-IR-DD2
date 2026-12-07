import {
  __resetBackendReachabilityForTests,
  isBackendDown,
  noteBackendNetworkError,
  noteBackendResponse,
  subscribeBackendReachability,
} from '../../utils/backendReachability';

describe('backendReachability (QA 2026-12-07)', () => {
  beforeEach(() => {
    __resetBackendReachabilityForTests();
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    __resetBackendReachabilityForTests();
  });

  it('état initial joignable', () => {
    expect(isBackendDown()).toBe(false);
  });

  it('noteBackendNetworkError passe down + notifie une seule fois', () => {
    const listener = jest.fn();
    subscribeBackendReachability(listener);
    noteBackendNetworkError();
    expect(isBackendDown()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(false);
    noteBackendNetworkError(); // idempotent
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('noteBackendResponse repasse up + notifie', () => {
    const listener = jest.fn();
    subscribeBackendReachability(listener);
    noteBackendNetworkError();
    noteBackendResponse();
    expect(isBackendDown()).toBe(false);
    expect(listener).toHaveBeenLastCalledWith(true);
  });

  it('un listener qui throw ne casse pas les autres', () => {
    const ok = jest.fn();
    subscribeBackendReachability(() => {
      throw new Error('boom');
    });
    subscribeBackendReachability(ok);
    noteBackendNetworkError();
    expect(ok).toHaveBeenCalledWith(false);
  });

  it('démarre une sonde lente tant que down (1 probe / 60 s)', () => {
    const originalFetch = globalThis.fetch;
    const fetchSpy = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    (globalThis as { fetch: unknown }).fetch = fetchSpy;
    noteBackendNetworkError();
    expect(fetchSpy).not.toHaveBeenCalled();
    jest.advanceTimersByTime(60_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(60_000);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    noteBackendResponse();
    jest.advanceTimersByTime(120_000);
    expect(fetchSpy).toHaveBeenCalledTimes(2); // sonde arrêtée
    (globalThis as { fetch: unknown }).fetch = originalFetch;
  });
});
