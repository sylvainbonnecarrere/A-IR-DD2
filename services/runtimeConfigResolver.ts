import { Agent, HistoryConfig, LLMConfig, LLMProvider, LocalLLMProfile } from '../types';
import { isLocalProvider } from '../utils/llmProviderUtils';
import { canUseDirectLocalEndpoint, isLocalEndpointUrl } from '../utils/localEndpointValidation';

interface RuntimeResolutionInput {
  provider: LLMProvider;
  llmConfigs: LLMConfig[];
  localLLMProfiles?: LocalLLMProfile[];
  localLLMProfileId?: string;
}

export interface RuntimeResolution {
  provider: LLMProvider;
  config: LLMConfig | null;
  credential: string;
  localProfile: LocalLLMProfile | null;
  identityKey: string;
}

function getBaseConfig(provider: LLMProvider, llmConfigs: LLMConfig[]): LLMConfig | null {
  return llmConfigs.find((config) => config.provider === provider) || null;
}

function getLocalProfile(localLLMProfileId: string | undefined, localLLMProfiles: LocalLLMProfile[]): LocalLLMProfile | null {
  if (!localLLMProfileId) {
    return null;
  }

  return localLLMProfiles.find((profile) => profile.id === localLLMProfileId) || null;
}

export function resolveRuntimeConfigByIdentity({
  provider,
  llmConfigs,
  localLLMProfiles = [],
  localLLMProfileId,
}: RuntimeResolutionInput): RuntimeResolution {
  const baseConfig = getBaseConfig(provider, llmConfigs);

  if (!isLocalProvider(provider)) {
    return {
      provider,
      config: baseConfig,
      // J8-SEC / US-SEC-05 (zero-secret) : aucune clé API côté client pour les cloud —
      // le proxy la déchiffre côté serveur. `credential` ne vaut que pour les locaux.
      credential: '',
      localProfile: null,
      identityKey: provider,
    };
  }

  const localProfile = getLocalProfile(localLLMProfileId, localLLMProfiles);
  // J8-SEC / US-SEC-06 : seuls les profils marqués `isLocalEndpoint === true` avec une
  // URL loopback strictement validée (`utils/localEndpointValidation.ts`) passent en
  // direct navigateur, sans clé. Toute autre valeur (endpoint non loopback, champ
  // `apiKey` legacy) est écartée ici — un provider cloud sans clé ne passe JAMAIS en
  // direct (fuite de prompts).
  const profileEndpoint = canUseDirectLocalEndpoint(localProfile) ? localProfile.endpoint : '';
  const configEndpoint = baseConfig?.localEndpoint && isLocalEndpointUrl(baseConfig.localEndpoint) ? baseConfig.localEndpoint : '';
  const legacyEndpoint = baseConfig?.apiKey && isLocalEndpointUrl(baseConfig.apiKey) ? baseConfig.apiKey : '';
  const resolvedEndpoint = profileEndpoint || configEndpoint || legacyEndpoint || '';

  return {
    provider,
    config: baseConfig
      ? {
          ...baseConfig,
          enabled: baseConfig.enabled && (localProfile?.enabled ?? true),
          localEndpoint: resolvedEndpoint,
          hasLocalEndpoint: !!resolvedEndpoint,
        }
      : null,
    credential: resolvedEndpoint,
    localProfile,
    identityKey: `${provider}:${localProfile?.id || localLLMProfileId || 'default'}`,
  };
}

export function resolveAgentRuntimeConfig(
  agent: Pick<Agent, 'llmProvider' | 'localLLMProfileId'> | null | undefined,
  llmConfigs: LLMConfig[],
  localLLMProfiles: LocalLLMProfile[] = [],
): RuntimeResolution {
  if (!agent) {
    return {
      provider: LLMProvider.Gemini,
      config: null,
      credential: '',
      localProfile: null,
      identityKey: 'missing-agent',
    };
  }

  return resolveRuntimeConfigByIdentity({
    provider: agent.llmProvider,
    localLLMProfileId: agent.localLLMProfileId,
    llmConfigs,
    localLLMProfiles,
  });
}

export function resolveHistoryRuntimeConfig(
  historyConfig: Pick<HistoryConfig, 'llmProvider'> | null | undefined,
  llmConfigs: LLMConfig[],
  localLLMProfiles: LocalLLMProfile[] = [],
  inheritedLocalLLMProfileId?: string,
): RuntimeResolution {
  if (!historyConfig) {
    return {
      provider: LLMProvider.Gemini,
      config: null,
      credential: '',
      localProfile: null,
      identityKey: 'missing-history',
    };
  }

  return resolveRuntimeConfigByIdentity({
    provider: historyConfig.llmProvider,
    localLLMProfileId: inheritedLocalLLMProfileId,
    llmConfigs,
    localLLMProfiles,
  });
}
