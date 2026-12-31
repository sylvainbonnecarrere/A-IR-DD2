/**
 * @file tests/unitaires/J4.2-LLMApiKeys.test.tsx
 * @description Tests for J4.2 - LLM API Keys fetch at login
 * @domain Design Domain - Authentication & LLM Configuration
 *
 * SCOPE:
 * - Credential statuses fetched from GET /api/llm/credentials/status after successful login
 *   (J8-SEC / US-SEC-02, write-only : AUCUNE cle API n'est recue ni stockee en memoire front)
 * - API keys stored ONLY in memory (React state), NOT in localStorage
 * - API keys cleared on logout
 * - Non-blocking: fetch failure doesn't prevent login success
 */

import React from 'react';
import { render, waitFor, act } from '@testing-library/react';
import { AuthProvider, useAuth } from '../../contexts';
import { authSessionStorage } from '../../utils/authSessionStorage';

const TEST_ONLY_PASSWORD = 'test-only-password-123';

const mockApiGet = jest.fn();

// Lot L2 : l'hydratation au boot appelle GET /api/auth/me — on route le mock fetch
// par URL pour ne pas consommer le mock du login/register.
function mockAuthFetch(payload: unknown) {
  global.fetch = jest.fn().mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/auth/me')) {
      return Promise.resolve({ ok: false, status: 401, json: async () => ({ error: 'Non authentifié' }) });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => payload });
  });
}

jest.mock('../../utils/apiClient', () => ({
  __esModule: true,
  default: {
    get: (...args: unknown[]) => mockApiGet(...args),
  },
}));

jest.mock('../../services/localLLMProfileService', () => ({
  __esModule: true,
  getAllProfiles: jest.fn().mockResolvedValue([]),
}));

jest.mock('../../services/llmConfigService', () => ({
  __esModule: true,
  getAllLLMConfigs: jest.fn().mockResolvedValue([]),
}));

/**
 * Test component to access useAuth hook
 */
const TestComponent = ({ onInit }: { onInit?: (auth: ReturnType<typeof useAuth>) => void }) => {
  const auth = useAuth();

  React.useEffect(() => {
    onInit?.(auth);
  }, [auth, onInit]);

  return (
    <div>
      <div data-testid="user">{auth.user?.email || 'Guest'}</div>
      <div data-testid="authenticated">{auth.isAuthenticated ? 'Yes' : 'No'}</div>
      <div data-testid="loading">{auth.isLoading ? 'Loading' : 'Ready'}</div>
      <div data-testid="api-keys-count">{auth.llmApiKeys?.length ?? 'null'}</div>
      <div data-testid="api-keys">
        {auth.llmApiKeys?.map((key) => (
          <span key={key.provider}>{key.provider}:***</span>
        ))}
      </div>
    </div>
  );
};

describe('J4.2: LLM API Keys Fetch at Login', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    authSessionStorage.clear();
    mockApiGet.mockResolvedValue({ data: [] });
    mockAuthFetch({});
  });

  describe('API Key Fetch on Login', () => {
    test('should fetch LLM API keys after successful login', async () => {
      const mockLoginResponse = {
        user: { id: '123', email: 'user@test.com', role: 'user' },
        accessToken: 'access-token-123',
        refreshToken: 'refresh-token-123',
      };

      const mockApiKeysResponse = [
        {
          provider: 'OpenAI',
          hasKey: true,
          maskedHint: 'sk-\u2026aaaa',
          isValid: true,
          capabilities: ['Chat'],
        },
        {
          provider: 'Anthropic',
          hasKey: true,
          maskedHint: 'sk-ant-\u2026bbbb',
          isValid: true,
          capabilities: ['Chat'],
        },
      ];

      let authState!: ReturnType<typeof useAuth>;

      mockAuthFetch(mockLoginResponse);
      mockApiGet.mockResolvedValue({ data: mockApiKeysResponse });

      const { getByTestId } = render(
        <AuthProvider>
          <TestComponent
            onInit={(auth) => {
              authState = auth;
            }}
          />
        </AuthProvider>,
      );

      // Initially guest mode
      expect(getByTestId('authenticated')).toHaveTextContent('No');
      expect(getByTestId('api-keys-count')).toHaveTextContent('null');

      // Call login
      await act(async () => {
        await authState.login('user@test.com', TEST_ONLY_PASSWORD);
      });

      // Wait for API key fetch
      await waitFor(() => {
        expect(getByTestId('api-keys-count')).toHaveTextContent('2');
      });

      // Verify keys are set
      expect(getByTestId('authenticated')).toHaveTextContent('Yes');
      expect(getByTestId('user')).toHaveTextContent('user@test.com');

      // J8-SEC / US-SEC-02 (zero-secret) : aucune cle API en memoire front
      expect(authState.llmApiKeys?.every((key) => key.apiKey === undefined)).toBe(true);
      expect(JSON.stringify(authState.llmApiKeys ?? [])).not.toContain('test-key-placeholder');
    });

    test('should handle API key fetch failure gracefully (non-blocking)', async () => {
      const mockLoginResponse = {
        user: { id: '123', email: 'user@test.com', role: 'user' },
        accessToken: 'access-token-123',
        refreshToken: 'refresh-token-123',
      };

      let authState!: ReturnType<typeof useAuth>;

      mockAuthFetch(mockLoginResponse);
      mockApiGet.mockRejectedValueOnce(new Error('Network Error'));

      const { getByTestId } = render(
        <AuthProvider>
          <TestComponent
            onInit={(auth) => {
              authState = auth;
            }}
          />
        </AuthProvider>,
      );

      await act(async () => {
        await authState.login('user@test.com', TEST_ONLY_PASSWORD);
      });

      // Login should succeed even if key fetch fails
      await waitFor(() => {
        expect(getByTestId('authenticated')).toHaveTextContent('Yes');
      });

      // API keys should be empty array (not null)
      expect(getByTestId('api-keys-count')).toHaveTextContent('0');
    });
  });

  describe('Session-Only Storage (Security)', () => {
    test('should NOT store API keys in localStorage', async () => {
      const mockLoginResponse = {
        user: { id: '123', email: 'user@test.com', role: 'user' },
        accessToken: 'access-token-123',
        refreshToken: 'refresh-token-123',
      };

      const mockApiKeysResponse = [
        {
          provider: 'OpenAI',
          hasKey: true,
          maskedHint: 'sk-\u2026aaaa',
          isValid: true,
        },
      ];

      let authState!: ReturnType<typeof useAuth>;

      mockAuthFetch(mockLoginResponse);
      mockApiGet.mockResolvedValue({ data: mockApiKeysResponse });

      render(
        <AuthProvider>
          <TestComponent
            onInit={(auth) => {
              authState = auth;
            }}
          />
        </AuthProvider>,
      );

      await act(async () => {
        await authState.login('user@test.com', TEST_ONLY_PASSWORD);
      });

      // Lot L2 : plus de session en localStorage — le holder mémoire ne contient
      // jamais de clés LLM, et aucune copie localStorage n'existe.
      expect(localStorage.getItem('auth_data_v1')).toBeNull();
      const stored = authSessionStorage.read();
      expect(stored.status === 'ok' ? JSON.stringify(stored.data) : '').not.toContain('openai-test-key-placeholder');
    });

    test('should clear API keys on logout', async () => {
      const mockLoginResponse = {
        user: { id: '123', email: 'user@test.com', role: 'user' },
        accessToken: 'access-token-123',
        refreshToken: 'refresh-token-123',
      };

      const mockApiKeysResponse = [
        {
          provider: 'OpenAI',
          hasKey: true,
          maskedHint: 'sk-\u2026aaaa',
          isValid: true,
        },
      ];

      let authState!: ReturnType<typeof useAuth>;

      mockAuthFetch(mockLoginResponse);
      mockApiGet.mockResolvedValue({ data: mockApiKeysResponse });

      const { getByTestId } = render(
        <AuthProvider>
          <TestComponent
            onInit={(auth) => {
              authState = auth;
            }}
          />
        </AuthProvider>,
      );

      // Login and get keys
      await act(async () => {
        await authState.login('user@test.com', TEST_ONLY_PASSWORD);
      });

      await waitFor(() => {
        expect(getByTestId('api-keys-count')).toHaveTextContent('1');
      });

      // Logout
      act(() => {
        authState.logout();
      });

      // API keys should be cleared
      await waitFor(() => {
        expect(getByTestId('api-keys-count')).toHaveTextContent('null');
      });
    });
  });

  describe('Bearer Token in API Key Request', () => {
    test('should include Authorization header with Bearer token', async () => {
      const mockLoginResponse = {
        user: { id: '123', email: 'user@test.com', role: 'user' },
        accessToken: 'mock-access-token-xyz',
        refreshToken: 'refresh-token-123',
      };

      let authState!: ReturnType<typeof useAuth>;

      mockAuthFetch(mockLoginResponse);

      render(
        <AuthProvider>
          <TestComponent
            onInit={(auth) => {
              authState = auth;
            }}
          />
        </AuthProvider>,
      );

      await act(async () => {
        await authState.login('user@test.com', TEST_ONLY_PASSWORD);
      });

      await waitFor(() => {
        expect(mockApiGet).toHaveBeenCalledWith(
          '/api/llm/credentials/status',
          expect.objectContaining({
            headers: expect.objectContaining({
              Authorization: 'Bearer mock-access-token-xyz',
            }),
          }),
        );
      });

      expect(mockApiGet).toHaveBeenCalledWith(
        '/api/llm/credentials/status',
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer mock-access-token-xyz',
          }),
        }),
      );
    });
  });

  describe('Register + API Key Fetch', () => {
    test('should fetch API keys after successful registration', async () => {
      const mockRegisterResponse = {
        user: { id: '456', email: 'newuser@test.com', role: 'user' },
        accessToken: 'access-token-456',
        refreshToken: 'refresh-token-456',
      };

      const mockApiKeysResponse = [];

      let authState!: ReturnType<typeof useAuth>;

      mockAuthFetch(mockRegisterResponse);
      mockApiGet.mockResolvedValue({ data: mockApiKeysResponse });

      const { getByTestId } = render(
        <AuthProvider>
          <TestComponent
            onInit={(auth) => {
              authState = auth;
            }}
          />
        </AuthProvider>,
      );

      await act(async () => {
        await authState.register('newuser@test.com', TEST_ONLY_PASSWORD);
      });

      // Verify registration succeeded and API key fetch was called
      await waitFor(() => {
        expect(getByTestId('authenticated')).toHaveTextContent('Yes');
        expect(getByTestId('api-keys-count')).toHaveTextContent('0');
      });
    });
  });
});
