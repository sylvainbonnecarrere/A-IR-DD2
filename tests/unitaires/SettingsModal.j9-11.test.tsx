/**
 * US-J9-11 — Paramètres LLM SANS capabilities :
 * la modale n'affiche plus d'éditeur de capabilities (plus de toggles), n'en envoie
 * plus au save, et affiche les capacités déclarées par l'adapter serveur
 * (/credentials/status → serverCapabilities) en LECTURE SEULE + texte d'aide.
 */
import { LLMProvider } from '../../types';

const updateConfigMock = jest.fn().mockResolvedValue({
  id: 'runtime-openai',
  provider: 'OpenAI',
  enabled: false,
  hasApiKey: false,
  hasLocalEndpoint: false,
  capabilities: {},
  apiKey: '',
  localEndpoint: '',
  createdAt: 'now',
  updatedAt: 'now',
});

let authState = {
  user: { email: 'j9-11@test.local' } as { email: string } | null,
  isAuthenticated: true,
  refreshRuntimeConfigState: jest.fn().mockResolvedValue(undefined),
};

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string) => key,
    locale: 'fr',
    setLocale: jest.fn(),
  }),
}));

jest.mock('../../hooks/useAuth', () => ({
  useAuth: () => authState,
}));

// Référence STABLE (comme le useMemo du vrai hook) : sinon l'effect de merge du
// SettingsModal reset le state à chaque render.
const hookConfigs = [
  {
    id: 'runtime-openai',
    provider: 'OpenAI',
    enabled: true,
    capabilities: { Chat: true },
    serverCapabilities: ['chat', 'tools', 'web_search'],
    hasApiKey: true,
    hasLocalEndpoint: false,
    maskedHint: 'sk-…4f2a',
    createdAt: 'now',
    updatedAt: 'now',
    apiKey: '',
    localEndpoint: '',
  },
];

jest.mock('../../hooks/useLLMConfigs', () => ({
  useLLMConfigs: () => ({
    configs: hookConfigs,
    loading: false,
    updateConfig: updateConfigMock,
    deleteConfig: jest.fn(),
    testCredential: jest.fn(),
  }),
}));

jest.mock('../../hooks/useSaveMode', () => ({
  useSaveMode: () => ({ saveMode: 'manual', setSaveMode: jest.fn(), isLoading: false }),
}));

jest.mock('../../hooks/useLocalLLMProfiles', () => ({
  useLocalLLMProfiles: () => ({
    profiles: [],
    loading: false,
    createProfile: jest.fn(),
    updateProfile: jest.fn(),
    deleteProfile: jest.fn(),
  }),
}));

jest.mock('../../hooks/useCloudConnectionProfiles', () => ({
  useCloudConnectionProfiles: () => ({
    profiles: [],
    loading: false,
    createProfile: jest.fn(),
    updateProfile: jest.fn(),
    deleteProfile: jest.fn(),
    testProfile: jest.fn(),
  }),
}));

jest.mock('../../contexts/NotificationContext', () => ({
  useNotifications: () => ({ addNotification: jest.fn() }),
}));

jest.mock('../../i18n/locales', () => ({
  locales: ['fr', 'en'],
  Locale: {},
}));

jest.mock('../../utils/llmProviderUtils', () => ({
  isLocalProvider: jest.fn(() => false),
  getInputLabel: jest.fn(() => 'API key'),
  getInputPlaceholder: jest.fn(() => 'placeholder'),
  getInputType: jest.fn(() => 'text'),
  getProviderHelperText: jest.fn(() => ''),
  isMaskedSecretValue: jest.fn((v?: string) => !!v && (v.includes('…') || v.includes('•'))),
  validateLLMConfigsForSave: jest.fn(() => ({})),
  sortLLMConfigsForDisplay: jest.fn((configs: { provider: string }[]) => [...configs]),
}));

jest.mock('../../components/UI', () => ({
  Button: ({
    children,
    onClick,
    disabled,
    type,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    type?: string;
  }) => React.createElement('button', { type: type || 'button', onClick, disabled }, children),
  ToggleSwitch: ({ checked, onChange }: { checked?: boolean; onChange?: (checked: boolean) => void }) =>
    React.createElement('input', {
      type: 'checkbox',
      checked,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.checked),
    }),
}));

jest.mock('../../components/Icons', () => ({
  CloseIcon: () => React.createElement('span', null, 'close'),
  PlusIcon: () => React.createElement('span', null, 'plus'),
}));

jest.mock('../../components/settings/LocalLLMProfileCard', () => ({
  LocalLLMProfileCard: () => React.createElement('div', null, 'profile-card'),
}));

jest.mock('../../components/settings/CloudConnectionProfileCard', () => ({
  CloudConnectionProfileCard: () => React.createElement('div', null, 'cloud-card'),
}));

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettingsModal } from '../../components/modals/SettingsModal';

const propConfigs = [
  {
    provider: LLMProvider.OpenAI,
    enabled: true,
    apiKey: '',
    capabilities: { Chat: true },
  },
];

describe('US-J9-11 — SettingsModal sans éditeur de capabilities', () => {
  beforeEach(() => {
    updateConfigMock.mockClear();
    authState = {
      user: { email: 'j9-11@test.local' },
      isAuthenticated: true,
      refreshRuntimeConfigState: jest.fn().mockResolvedValue(undefined),
    };
  });

  test('aucun toggle de capability affiché (seul le toggle `enabled` du provider est une checkbox)', () => {
    render(React.createElement(SettingsModal, { llmConfigs: propConfigs, onClose: jest.fn(), onSave: jest.fn() }));

    // Le bloc capabilities a disparu : une seule checkbox = le toggle enabled du provider
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });

  test('capacités déclarées par le serveur (/credentials/status) affichées en lecture seule + texte d\u2019aide', () => {
    render(React.createElement(SettingsModal, { llmConfigs: propConfigs, onClose: jest.fn(), onSave: jest.fn() }));

    // Badges lecture seule (mapping serveur chat/tools/web_search -> Chat/Function Calling/Web Search)
    expect(screen.getByText('Chat')).toBeInTheDocument();
    expect(screen.getByText('Function Calling')).toBeInTheDocument();
    expect(screen.getByText('Web Search')).toBeInTheDocument();
    // Texte d'aide : les capabilities se règlent sur le prototype / l'agent
    expect(screen.getByText('settings_llm_capabilities_readonly')).toBeInTheDocument();
  });

  test('save : le payload envoyé ne contient plus le champ `capabilities`', async () => {
    render(React.createElement(SettingsModal, { llmConfigs: propConfigs, onClose: jest.fn(), onSave: jest.fn() }));

    // Toggle le provider OFF pour déclencher un save
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'save' }));

    await waitFor(() => expect(updateConfigMock).toHaveBeenCalled());
    const payload = updateConfigMock.mock.calls[0][1];
    expect(payload).not.toHaveProperty('capabilities');
    expect(payload).toMatchObject({ enabled: false });
  });
});
