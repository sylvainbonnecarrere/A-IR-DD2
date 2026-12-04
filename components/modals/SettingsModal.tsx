import React, { useState, useEffect } from 'react';
import {
  CloudConnectionProfile,
  CloudConnectionProfileDraft,
  LLMConfig,
  LLMCapability,
  LLMProvider,
  LocalLLMProfile,
  ILLMConfigUI,
} from '../../types';
import { Button, ToggleSwitch } from '../UI';
import { CloseIcon, PlusIcon } from '../Icons';
import { useLocalization } from '../../hooks/useLocalization';
import { useNotifications } from '../../contexts/NotificationContext';
import { useAuth } from '../../hooks/useAuth';
import { useLLMConfigs } from '../../hooks/useLLMConfigs';
import { useSaveMode } from '../../hooks/useSaveMode';
import { useLocalLLMProfiles } from '../../hooks/useLocalLLMProfiles';
import { useCloudConnectionProfiles } from '../../hooks/useCloudConnectionProfiles';
import { locales, Locale } from '../../i18n/locales';
import {
  isLocalProvider,
  getInputLabel,
  getInputPlaceholder,
  getInputType,
  getProviderHelperText,
  isMaskedSecretValue,
  validateLLMConfigsForSave,
} from '../../utils/llmProviderUtils';
import { LocalLLMProfileCard } from '../settings/LocalLLMProfileCard';
import { CloudConnectionProfileCard } from '../settings/CloudConnectionProfileCard';

interface SettingsModalProps {
  llmConfigs: LLMConfig[];
  onClose: () => void;
  onSave: (llmConfigs: LLMConfig[]) => void;
}

interface LLMConfigWithHasKey extends LLMConfig {
  hasApiKey?: boolean; // For authenticated mode - indicates if key exists without showing it
  hasLocalEndpoint?: boolean; // For authenticated mode - indicates if endpoint exists
}

function areCapabilitiesEqual(left: LLMConfigWithHasKey['capabilities'], right: LLMConfigWithHasKey['capabilities']): boolean {
  const leftEntries = Object.entries(left || {}).sort(([a], [b]) => a.localeCompare(b));
  const rightEntries = Object.entries(right || {}).sort(([a], [b]) => a.localeCompare(b));

  if (leftEntries.length !== rightEntries.length) {
    return false;
  }

  return leftEntries.every(([key, value], index) => {
    const [rightKey, rightValue] = rightEntries[index];
    return key === rightKey && value === rightValue;
  });
}

function areConfigsEqual(left: LLMConfigWithHasKey[], right: LLMConfigWithHasKey[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((config, index) => {
    const other = right[index];
    return (
      config.provider === other.provider &&
      config.enabled === other.enabled &&
      (config.apiKey || '') === (other.apiKey || '') &&
      (config.localEndpoint || '') === (other.localEndpoint || '') &&
      config.hasApiKey === other.hasApiKey &&
      config.hasLocalEndpoint === other.hasLocalEndpoint &&
      areCapabilitiesEqual(config.capabilities, other.capabilities)
    );
  });
}

function areProfilesEqual(left: LocalLLMProfile[], right: LocalLLMProfile[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((profile, index) => {
    const other = right[index];
    return (
      profile.id === other.id &&
      profile.name === other.name &&
      profile.endpoint === other.endpoint &&
      profile.enabled === other.enabled &&
      profile.detectedModel === other.detectedModel &&
      areCapabilitiesEqual(profile.capabilities, other.capabilities)
    );
  });
}

function areSetsEqual(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) {
    return false;
  }

  for (const value of left) {
    if (!right.has(value)) {
      return false;
    }
  }

  return true;
}

function areCloudProfilesEqual(left: CloudConnectionProfileDraft[], right: CloudConnectionProfileDraft[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function toCloudProfileDraft(profile: CloudConnectionProfile): CloudConnectionProfileDraft {
  return {
    ...profile,
    secretInput: {},
  };
}

function buildCloudProfilePayload(profile: CloudConnectionProfileDraft) {
  if (profile.provider === 's3') {
    return {
      displayName: profile.displayName || 'Profil cloud',
      provider: 's3' as const,
      enabled: profile.enabled,
      replaceSecret: !!(profile.secretInput?.accessKeyId || profile.secretInput?.secretAccessKey),
      s3: {
        accessKeyId: profile.secretInput?.accessKeyId || undefined,
        secretAccessKey: profile.secretInput?.secretAccessKey || undefined,
        bucketName: profile.target.bucketName || '',
        region: profile.target.region || '',
        endpoint: profile.target.endpoint || undefined,
        forcePathStyle: profile.target.forcePathStyle,
        keyPrefix: profile.target.keyPrefix || undefined,
      },
    };
  }

  return {
    displayName: profile.displayName || 'Profil cloud',
    provider: 'gcs' as const,
    enabled: profile.enabled,
    replaceSecret: !!profile.secretInput?.serviceAccountKey,
    gcs: {
      projectId: profile.target.projectId || '',
      bucketName: profile.target.bucketName || '',
      serviceAccountKey: profile.secretInput?.serviceAccountKey || undefined,
      location: profile.target.location || undefined,
      keyPrefix: profile.target.keyPrefix || undefined,
    },
  };
}

export const SettingsModal = ({ llmConfigs: propConfigs, onClose, onSave }: SettingsModalProps) => {
  const [currentLLMConfigs, setCurrentLLMConfigs] = useState<LLMConfigWithHasKey[]>(JSON.parse(JSON.stringify(propConfigs)));
  const { t, locale, setLocale } = useLocalization();
  const { addNotification } = useNotifications();
  const { user, isAuthenticated, refreshRuntimeConfigState } = useAuth();
  const { configs: hookConfigs, loading: hookLoading, updateConfig, deleteConfig: _deleteConfig, testCredential } = useLLMConfigs();
  const { saveMode, setSaveMode, isLoading: saveModeLoading } = useSaveMode();
  const {
    profiles: hookProfiles,
    loading: hookProfilesLoading,
    createProfile: createLLMProfile,
    updateProfile: updateLLMProfile,
    deleteProfile: deleteLLMProfile,
  } = useLocalLLMProfiles();
  const {
    profiles: hookCloudProfiles,
    loading: hookCloudProfilesLoading,
    createProfile: createCloudProfile,
    updateProfile: updateCloudProfile,
    deleteProfile: deleteCloudProfile,
    testProfile: testCloudProfile,
  } = useCloudConnectionProfiles();

  // Draft state for local LLM profiles (edited in-modal, saved on "Enregistrer")
  const [localProfiles, setLocalProfiles] = useState<LocalLLMProfile[]>([]);
  // Track IDs that existed at open time, to detect deletions on save
  const [originalProfileIds, setOriginalProfileIds] = useState<Set<string>>(new Set());
  const [cloudProfiles, setCloudProfiles] = useState<CloudConnectionProfileDraft[]>([]);
  const [originalCloudProfileIds, setOriginalCloudProfileIds] = useState<Set<string>>(new Set());
  const [testingCloudProfileId, setTestingCloudProfileId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'llms' | 'cloud' | 'save' | 'language'>('llms');
  const [isSaving, setIsSaving] = useState(false);
  // QA 2026-12-03 : erreurs de validation affichées inline sous le champ concerné
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // J8-SEC / US-SEC-05 : test write-only d'une clé côté serveur (jamais de clé en state)
  const [testingProvider, setTestingProvider] = useState<string | null>(null);

  const notifyError = (title: string, message: string) => {
    addNotification({
      type: 'error',
      title,
      message,
      duration: 5000,
    });
  };

  // Load authenticated user's configs from hook on auth state change
  // When user logs in, hookConfigs will have their saved configs from API
  // ALSO: In guest mode, hookConfigs contains localStorage configs
  // ⭐ NEW: Merge for BOTH authenticated AND guest mode
  useEffect(() => {
    if (!hookLoading) {
      const apiConfigsMap = new Map(hookConfigs.map((hc) => [hc.provider?.trim() || '', hc]));

      const mergedConfigs: LLMConfigWithHasKey[] = propConfigs.map((defaultConfig) => {
        const userConfig = apiConfigsMap.get(defaultConfig.provider?.trim() || '');

        if (!userConfig) {
          return defaultConfig;
        }

        return {
          provider: defaultConfig.provider,
          // QA 2026-12-03 : `enabled` était perdu dans ce merge (champ absent du littéral)
          // → tous les toggles on/off apparaissaient OFF + warning React
          // "controlled input to uncontrolled" (UI.tsx ToggleSwitch checked=undefined).
          enabled: userConfig.enabled ?? defaultConfig.enabled ?? false,
          // J8-SEC : en mode authentifié, aucune clé n'est jamais en state (write-only)
          apiKey: userConfig.apiKey || '',
          localEndpoint: userConfig.localEndpoint || '',
          capabilities: userConfig.capabilities || defaultConfig.capabilities,
          hasApiKey: userConfig.hasApiKey,
          hasLocalEndpoint: userConfig.hasLocalEndpoint,
          maskedHint: userConfig.maskedHint,
        } as LLMConfigWithHasKey;
      });

      setCurrentLLMConfigs((prev) => (areConfigsEqual(prev, mergedConfigs) ? prev : mergedConfigs));
    }
  }, [hookLoading, hookConfigs, propConfigs]);

  // Initialise/migrate local profiles draft when hook finishes loading
  useEffect(() => {
    if (hookProfilesLoading) return;

    if (hookProfiles.length > 0) {
      // Normal case: use loaded profiles as draft
      setLocalProfiles((prev) => (areProfilesEqual(prev, hookProfiles) ? prev : hookProfiles));

      const nextOriginalIds = new Set(hookProfiles.map((p) => p.id));
      setOriginalProfileIds((prev) => (areSetsEqual(prev, nextOriginalIds) ? prev : nextOriginalIds));
    } else {
      // Cold start OR migration: check if legacy single endpoint exists
      const localConfig = currentLLMConfigs.find((c) => isLocalProvider(c.provider));
      const legacyEndpoint = localConfig?.localEndpoint;
      if (legacyEndpoint && !isMaskedSecretValue(legacyEndpoint)) {
        // Idempotent migration: show legacy endpoint as "Premier LLM"
        const migratedProfiles = [
          {
            id: '',
            name: 'Premier LLM',
            endpoint: legacyEndpoint,
            capabilities: {} as LocalLLMProfile['capabilities'],
            enabled: true,
          },
        ];

        setLocalProfiles((prev) => (areProfilesEqual(prev, migratedProfiles) ? prev : migratedProfiles));
      } else {
        setLocalProfiles((prev) => (prev.length === 0 ? prev : []));
      }
      setOriginalProfileIds((prev) => (prev.size === 0 ? prev : new Set()));
    }
  }, [hookProfiles, hookProfilesLoading, currentLLMConfigs]);

  useEffect(() => {
    if (!isAuthenticated) {
      setCloudProfiles((prev) => (prev.length === 0 ? prev : []));
      setOriginalCloudProfileIds((prev) => (prev.size === 0 ? prev : new Set()));
      return;
    }

    if (hookCloudProfilesLoading) {
      return;
    }

    const drafts = hookCloudProfiles.map(toCloudProfileDraft);
    setCloudProfiles((prev) => (areCloudProfilesEqual(prev, drafts) ? prev : drafts));

    const nextIds = new Set(hookCloudProfiles.map((profile) => profile.id));
    setOriginalCloudProfileIds((prev) => (areSetsEqual(prev, nextIds) ? prev : nextIds));
  }, [hookCloudProfiles, hookCloudProfilesLoading, isAuthenticated]);

  // --- Local profile handlers (draft mutations, persisted on Save) ---
  const handleAddProfile = () => {
    setLocalProfiles((prev) => [
      ...prev,
      {
        id: '',
        name: '',
        endpoint: 'http://localhost:11434',
        capabilities: {} as LocalLLMProfile['capabilities'],
        enabled: true,
      },
    ]);
  };

  const handleDeleteProfile = (index: number) => {
    setLocalProfiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleProfileChange = (index: number, updated: LocalLLMProfile) => {
    setLocalProfiles((prev) => prev.map((p, i) => (i === index ? updated : p)));
  };

  const handleAddCloudProfile = () => {
    setCloudProfiles((prev) => [
      ...prev,
      {
        id: '',
        displayName: '',
        provider: 's3',
        enabled: true,
        hasSecretMaterial: false,
        target: {
          bucketName: '',
          region: '',
          endpoint: null,
          forcePathStyle: false,
          keyPrefix: null,
        },
        status: {
          state: 'missing_secret',
          lastValidatedAt: null,
          lastErrorCode: null,
          lastValidationMessage: null,
        },
        secretSummary: {},
        secretInput: {},
      },
    ]);
  };

  const handleDeleteCloudProfile = (index: number) => {
    setCloudProfiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCloudProfileChange = (index: number, updated: CloudConnectionProfileDraft) => {
    setCloudProfiles((prev) => prev.map((profile, currentIndex) => (currentIndex === index ? updated : profile)));
  };

  const handleTestCloudProfile = async (index: number) => {
    const profile = cloudProfiles[index];
    if (!profile?.id) {
      return;
    }

    setTestingCloudProfileId(profile.id);
    try {
      const result = await testCloudProfile(profile.id, false);
      if (result.profile) {
        handleCloudProfileChange(index, toCloudProfileDraft(result.profile));
      }
    } catch (err) {
      notifyError(t('settings_cloud_test_error_title', 'Erreur test cloud'), err instanceof Error ? err.message : 'Test impossible');
    } finally {
      setTestingCloudProfileId(null);
    }
  };

  const handleProviderToggle = (provider: LLMProvider, enabled: boolean) => {
    setCurrentLLMConfigs((prev) => prev.map((c) => (c.provider === provider ? { ...c, enabled } : c)));
  };

  const handleCapabilityToggle = (provider: LLMProvider, capability: LLMCapability, enabled: boolean) => {
    setCurrentLLMConfigs((prev) =>
      prev.map((c) => (c.provider === provider ? { ...c, capabilities: { ...c.capabilities, [capability]: enabled } } : c)),
    );
  };

  const handleApiKeyChange = (provider: LLMProvider, apiKey: string) => {
    setCurrentLLMConfigs((prev) => prev.map((c) => (c.provider === provider ? { ...c, apiKey } : c)));
    // QA 2026-12-03 : efface l'erreur inline du champ dès que l'utilisateur corrige
    setFieldErrors((prev) => {
      if (!prev[provider]) return prev;
      const next = { ...prev };
      delete next[provider];
      return next;
    });
  };

  // J8-SEC / US-SEC-05 : test write-only de la clé saisie (ou stockée) côté serveur
  const handleTestApiKey = async (provider: LLMProvider, typedKey: string) => {
    if (!isAuthenticated) return;
    setTestingProvider(provider);
    try {
      const apiKey = typedKey.trim();
      const result = await testCredential(provider, apiKey && !isMaskedSecretValue(apiKey) ? apiKey : undefined);
      addNotification({
        type: result.valid ? 'success' : 'error',
        title: result.valid ? `Clé ${provider} valide` : `Clé ${provider} invalide`,
        message: result.maskedHint ? `Empreinte: ${result.maskedHint}` : "Test effectué côté serveur (la clé n'est jamais renvoyée).",
        duration: 5000,
      });
    } catch (err) {
      notifyError(`Test de la clé ${provider}`, err instanceof Error ? err.message : 'Test impossible');
    } finally {
      setTestingProvider(null);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    let finalConfigs = currentLLMConfigs;

    try {
      // Build a map of original (API) configs for comparison
      const originalConfigsMap = new Map(hookConfigs.map((hc) => [hc.provider, hc]));

      // QA 2026-12-03 vague 3 : validation formulaire AVANT sauvegarde, signalée inline
      // (helper pur testable : validateLLMConfigsForSave).
      const errors = validateLLMConfigsForSave(currentLLMConfigs, originalConfigsMap);
      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
        notifyError(
          t('settings_save_error_title', 'Erreur de sauvegarde'),
          'Certains champs sont invalides — corrigez les erreurs affichées en rouge.',
        );
        setIsSaving(false);
        return;
      }
      setFieldErrors({});

      // Track all saves to get responses
      const savePromises: Promise<ILLMConfigUI>[] = [];

      // STEP 1: Iterate all configs and save those that changed
      for (const config of currentLLMConfigs) {
        const originalConfig = originalConfigsMap.get(config.provider);

        // Determine if config changed - FIXED: Don't require endpoint to be non-empty
        const enabledChanged = !originalConfig || originalConfig.enabled !== config.enabled;
        const apiKeyChanged = !!config.apiKey && !isMaskedSecretValue(config.apiKey) && config.apiKey !== originalConfig?.apiKey;
        const endpointChanged =
          !originalConfig || (config.localEndpoint !== originalConfig?.localEndpoint && !isMaskedSecretValue(config.localEndpoint));
        const capabilitiesChanged = JSON.stringify(config.capabilities) !== JSON.stringify(originalConfig?.capabilities);

        // Save if ANY field changed
        if (enabledChanged || apiKeyChanged || endpointChanged || capabilitiesChanged) {
          console.debug(`[SettingsModal] Saving ${config.provider}`);

          // Send both fields - backend will use the appropriate one based on provider type
          savePromises.push(
            updateConfig(
              config.provider,
              {
                apiKey: config.apiKey,
                localEndpoint: config.localEndpoint,
                enabled: config.enabled,
                capabilities: config.capabilities,
              },
              false,
            ),
          );
        }
      }

      // STEP 2: Wait for all saves to complete and get responses
      if (savePromises.length > 0) {
        const savedConfigs = await Promise.all(savePromises);

        // STEP 3: Build final configs with server responses merged in
        finalConfigs = currentLLMConfigs.map((config): LLMConfigWithHasKey => {
          const savedResponse = savedConfigs.find((sc) => sc.provider === config.provider);
          if (savedResponse) {
            return {
              ...config,
              enabled: savedResponse.enabled,
              capabilities: savedResponse.capabilities as LLMConfigWithHasKey['capabilities'],
              localEndpoint: savedResponse.localEndpoint || '',
              // J8-SEC / US-SEC-05 : la clé n'est jamais conservée en state (write-only)
              apiKey: '',
              hasApiKey: savedResponse.hasApiKey,
              hasLocalEndpoint: savedResponse.hasLocalEndpoint,
              maskedHint: savedResponse.maskedHint,
            };
          }
          return config;
        });
      }

      // STEP 4: Update UI state with final configs
      setCurrentLLMConfigs(finalConfigs);
    } catch (err) {
      console.error('[SettingsModal] Failed to save configs:', err);
      notifyError(
        t('settings_save_error_title', 'Erreur de sauvegarde'),
        err instanceof Error ? err.message : 'Impossible de sauvegarder les configurations',
      );
      setIsSaving(false);
      return;
    }

    // Also update local state and parent
    // Save local LLM profiles: create new, update modified, delete removed
    try {
      // 1. Create or update profiles in draft
      for (const profile of localProfiles) {
        const data = {
          name: profile.name || 'LLM local',
          endpoint: profile.endpoint,
          capabilities: profile.capabilities as Record<string, boolean>,
          enabled: profile.enabled,
          detectedModel: profile.detectedModel ?? null,
        };
        if (!profile.id) {
          // New profile (no persisted id yet) — skip if both name and endpoint are empty
          if (profile.name.trim() || profile.endpoint.trim()) {
            await createLLMProfile(data, false);
          }
        } else {
          // Existing profile
          await updateLLMProfile(profile.id, data, false);
        }
      }
      // 2. Delete profiles that were removed during the session
      for (const id of originalProfileIds) {
        if (!localProfiles.some((p) => p.id === id)) {
          await deleteLLMProfile(id, false);
        }
      }
    } catch (profileErr) {
      console.error('[SettingsModal] Failed to save local LLM profiles:', profileErr);
      notifyError(
        t('settings_local_profiles_error_title', 'Erreur profils LLM locaux'),
        profileErr instanceof Error ? profileErr.message : 'Sauvegarde échouée',
      );
    }

    try {
      for (const profile of cloudProfiles) {
        const data = buildCloudProfilePayload(profile);
        if (!profile.id) {
          if (profile.displayName.trim() || profile.target.bucketName.trim()) {
            await createCloudProfile(data, false);
          }
        } else {
          await updateCloudProfile(profile.id, data, false);
        }
      }

      for (const id of originalCloudProfileIds) {
        if (!cloudProfiles.some((profile) => profile.id === id)) {
          await deleteCloudProfile(id, false);
        }
      }
    } catch (cloudErr) {
      console.error('[SettingsModal] Failed to save cloud profiles:', cloudErr);
      notifyError(
        t('settings_cloud_profiles_error_title', 'Erreur profils cloud'),
        cloudErr instanceof Error ? cloudErr.message : 'Sauvegarde échouée',
      );
      setIsSaving(false);
      return;
    }

    await refreshRuntimeConfigState();

    setIsSaving(false);
    // Notify parent so it can persist non-LLM preferences if needed.
    onSave(finalConfigs);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-60 backdrop-blur-sm"
      aria-modal="true"
      role="dialog"
    >
      <div className="bg-gray-800 border border-gray-700 rounded-lg shadow-xl w-full max-w-[37.125rem] m-4">
        {/* Custom Header with User Info */}
        <div className="flex flex-col p-4 border-b border-gray-700">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-lg font-semibold text-gray-100">{t('settings_title')}</h2>
            <Button variant="ghost" onClick={onClose} className="p-2">
              <CloseIcon />
            </Button>
          </div>
          {isAuthenticated && user ? (
            <p className="text-sm text-gray-400">
              pour l'utilisateur <span className="text-yellow-400 font-semibold">{user.email}</span>
            </p>
          ) : (
            <p className="text-sm text-gray-400">
              Mode <span className="text-indigo-400 font-semibold">Invité</span> - Paramètres en localStorage
            </p>
          )}
        </div>

        {/* Content */}
        <div className="p-6">
          <div className="border-b border-gray-700">
            <nav className="-mb-px flex space-x-6" aria-label="Tabs">
              <button
                type="button"
                onClick={() => setActiveTab('llms')}
                className={`whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm transition-colors ${activeTab === 'llms' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-500'}`}
              >
                {t('settings_llms_tab')}
              </button>
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={() => setActiveTab('cloud')}
                  className={`whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm transition-colors ${activeTab === 'cloud' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-500'}`}
                >
                  Cloud
                </button>
              )}
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={() => setActiveTab('save')}
                  className={`whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm transition-colors ${activeTab === 'save' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-500'}`}
                >
                  Enregistrement
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('language')}
                className={`whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm transition-colors ${activeTab === 'language' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-500'}`}
              >
                {t('settings_language_tab')}
              </button>
            </nav>
          </div>
          <div className="pt-4 max-h-[60vh] overflow-y-auto pr-2">
            {activeTab === 'cloud' && (
              <div className="space-y-6">
                <div className="bg-indigo-900/20 border border-indigo-600/30 rounded-lg p-4">
                  <h4 className="text-sm font-semibold text-indigo-400 mb-3">Profils cloud securises</h4>
                  <p className="text-sm text-gray-400 mb-4">
                    Les secrets S3/GCS sont centralises ici puis references par les agents via un profil, sans re-saisie dans la persistence
                    agent.
                  </p>

                  {hookCloudProfilesLoading ? (
                    <p className="text-sm text-gray-400 animate-pulse">Chargement des profils cloud...</p>
                  ) : (
                    <div className="space-y-4">
                      {cloudProfiles.length === 0 && (
                        <div className="rounded-lg border border-gray-700 bg-gray-800/50 px-3 py-3 text-sm text-gray-400">
                          Aucun profil cloud configure.
                        </div>
                      )}

                      {cloudProfiles.map((profile, index) => (
                        <CloudConnectionProfileCard
                          key={profile.id || `cloud-new-${index}`}
                          profile={profile}
                          onChange={(updated) => handleCloudProfileChange(index, updated)}
                          onDelete={() => handleDeleteCloudProfile(index)}
                          onTest={profile.id ? () => handleTestCloudProfile(index) : undefined}
                          isTesting={testingCloudProfileId === profile.id}
                        />
                      ))}

                      <button
                        type="button"
                        onClick={handleAddCloudProfile}
                        className="flex items-center gap-2 px-3 py-2 text-sm text-indigo-400 hover:text-indigo-300 hover:bg-gray-700/50 rounded-md border border-dashed border-indigo-600/50 hover:border-indigo-400 transition-colors w-full justify-center"
                      >
                        <PlusIcon width={14} height={14} />
                        Ajouter un profil cloud
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
            {activeTab === 'language' && (
              <div className="space-y-4">
                <div className="bg-indigo-900/20 border border-indigo-600/30 rounded-lg p-4">
                  <h4 className="text-sm font-semibold text-indigo-400 mb-3">{t('settings_language_title')}</h4>
                  <p className="text-sm text-gray-400 mb-4">{t('settings_language_desc')}</p>

                  <div className="grid grid-cols-1 gap-3">
                    {Object.entries(locales).map(([localeCode, localeName]) => (
                      <label
                        key={localeCode}
                        className={`flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all ${
                          locale === localeCode
                            ? 'bg-indigo-900/40 border-2 border-indigo-500'
                            : 'bg-gray-800 border-2 border-transparent hover:border-gray-600'
                        }`}
                      >
                        <input
                          type="radio"
                          name="language"
                          value={localeCode}
                          checked={locale === localeCode}
                          onChange={async () => {
                            try {
                              await setLocale(localeCode as Locale);
                            } catch (err) {
                              console.error('Failed to set language:', err);
                            }
                          }}
                          className="w-4 h-4 accent-indigo-500"
                        />
                        <div className="flex-1">
                          <span className="text-sm font-medium text-gray-200">{localeName}</span>
                        </div>
                        {locale === localeCode && (
                          <span className="text-xs bg-indigo-500/30 text-indigo-300 px-2 py-1 rounded">Actuelle</span>
                        )}
                      </label>
                    ))}
                  </div>

                  {/* Info supplémentaire */}
                  <div className="text-xs text-gray-500 bg-gray-800/50 rounded-lg p-3 mt-4">
                    {t('settings_language_saved')} {isAuthenticated ? t('settings_language_profile') : t('settings_language_localstorage')}.
                  </div>
                </div>
              </div>
            )}
            {activeTab === 'save' && (
              <div className="space-y-6">
                <div className="bg-indigo-900/20 border border-indigo-600/30 rounded-lg p-4">
                  <h4 className="text-sm font-semibold text-indigo-400 mb-3">Mode d'enregistrement</h4>
                  <p className="text-sm text-gray-400 mb-4">Choisissez comment sauvegarder votre travail sur le workflow.</p>

                  <div className="space-y-3">
                    {/* Option Manuel */}
                    <label
                      className={`flex items-start gap-3 p-4 rounded-lg cursor-pointer transition-all ${
                        saveMode === 'manual'
                          ? 'bg-indigo-900/40 border-2 border-indigo-500'
                          : 'bg-gray-800 border-2 border-transparent hover:border-gray-600'
                      }`}
                    >
                      <input
                        type="radio"
                        name="saveMode"
                        value="manual"
                        checked={saveMode === 'manual'}
                        onChange={() => setSaveMode('manual')}
                        className="mt-1 w-4 h-4 accent-indigo-500"
                        disabled={saveModeLoading}
                      />
                      <div className="flex-1">
                        <span className="text-sm font-medium text-gray-200 block">Manuel</span>
                        <span className="text-xs text-gray-400 mt-1 block">
                          Un bouton de sauvegarde apparaît sur le workflow. Cliquez dessus ou utilisez Ctrl+S pour enregistrer vos
                          modifications.
                        </span>
                      </div>
                      {saveMode === 'manual' && <span className="text-xs bg-indigo-500/30 text-indigo-300 px-2 py-1 rounded">Actif</span>}
                    </label>

                    {/* Option Automatique */}
                    <label
                      className={`flex items-start gap-3 p-4 rounded-lg cursor-pointer transition-all ${
                        saveMode === 'auto'
                          ? 'bg-indigo-900/40 border-2 border-indigo-500'
                          : 'bg-gray-800 border-2 border-transparent hover:border-gray-600'
                      }`}
                    >
                      <input
                        type="radio"
                        name="saveMode"
                        value="auto"
                        checked={saveMode === 'auto'}
                        onChange={() => setSaveMode('auto')}
                        className="mt-1 w-4 h-4 accent-indigo-500"
                        disabled={saveModeLoading}
                      />
                      <div className="flex-1">
                        <span className="text-sm font-medium text-gray-200 block">Automatique</span>
                        <span className="text-xs text-gray-400 mt-1 block">
                          Vos modifications sont enregistrées automatiquement après chaque action. Le bouton de sauvegarde n'apparaît pas.
                        </span>
                      </div>
                      {saveMode === 'auto' && <span className="text-xs bg-indigo-500/30 text-indigo-300 px-2 py-1 rounded">Actif</span>}
                    </label>
                  </div>

                  {saveModeLoading && <p className="text-xs text-gray-500 mt-3 animate-pulse">Chargement du mode...</p>}
                </div>

                {/* Info supplémentaire */}
                <div className="text-xs text-gray-500 bg-gray-800/50 rounded-lg p-3">
                  💡 <strong>Conseil :</strong> Le mode manuel est recommandé pour les workflows complexes. Il vous permet de contrôler
                  précisément quand vos modifications sont persistées.
                </div>
              </div>
            )}
            {activeTab === 'llms' && (
              <div className="space-y-6">
                {!isAuthenticated && (
                  <div className="p-3 rounded-md bg-amber-900/30 border border-amber-700/50">
                    <p className="text-sm text-amber-400">{t('settings_guest_mode_warning')}</p>
                  </div>
                )}
                {currentLLMConfigs.map(({ provider, enabled, capabilities, apiKey, hasApiKey, maskedHint }) => (
                  <div key={provider}>
                    <div className="flex items-center justify-between">
                      <h3 className="text-lg font-semibold text-gray-200">{provider}</h3>
                      <ToggleSwitch checked={enabled} onChange={(checked) => handleProviderToggle(provider, checked)} />
                    </div>
                    {enabled && (
                      <div className="pl-4 mt-4 space-y-4 border-l-2 border-gray-700">
                        {!isLocalProvider(provider) ? (
                          <>
                            {/* Cloud provider: saisie WRITE-ONLY (J8-SEC) — la clé part à
                                POST /api/llm/credentials, n'est jamais renvoyée ni conservée en state */}
                            <div>
                              <label htmlFor={`${provider}-credentials`} className="block text-sm font-medium text-gray-400 mb-1">
                                {getInputLabel(provider)}
                              </label>
                              <input
                                id={`${provider}-credentials`}
                                type={getInputType(provider)}
                                autoComplete="off"
                                autoCorrect="off"
                                autoCapitalize="off"
                                spellCheck={false}
                                value={apiKey || ''}
                                onChange={(e) => handleApiKeyChange(provider as LLMProvider, e.target.value)}
                                placeholder={
                                  hasApiKey && maskedHint
                                    ? `Clé enregistrée (${maskedHint}) — saisir pour remplacer`
                                    : getInputPlaceholder(provider)
                                }
                                className="w-full p-2 text-sm bg-gray-700 border border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                              {fieldErrors[provider] && (
                                <p className="text-xs text-red-400 mt-1" role="alert">
                                  {fieldErrors[provider]}
                                </p>
                              )}
                              {isAuthenticated && hasApiKey && (
                                <p className="text-xs text-green-500 mt-1">
                                  🔒 Clé chiffrée côté serveur ({maskedHint ?? 'enregistrée'}) — jamais renvoyée au navigateur.
                                </p>
                              )}
                              {getProviderHelperText(provider) && (
                                <p className="text-xs text-gray-500 mt-1">{getProviderHelperText(provider)}</p>
                              )}
                              {isAuthenticated && (
                                <button
                                  type="button"
                                  onClick={() => handleTestApiKey(provider as LLMProvider, apiKey || '')}
                                  disabled={testingProvider === provider}
                                  className="mt-2 px-3 py-1.5 text-xs text-indigo-300 border border-indigo-600/50 rounded-md hover:bg-indigo-900/40 disabled:opacity-50"
                                >
                                  {testingProvider === provider ? 'Test en cours…' : 'Tester la clé (côté serveur)'}
                                </button>
                              )}
                            </div>

                            {/* Cloud provider: capabilities toggles */}
                            <div className="space-y-2 pt-2">
                              {Object.keys(capabilities)
                                .sort()
                                .map((capStr) => {
                                  const cap = capStr as LLMCapability;
                                  return (
                                    <div key={cap} className="flex items-center justify-between">
                                      <div className="flex items-center">
                                        <span className="text-sm text-gray-400">{cap}</span>
                                        {cap === LLMCapability.WebSearch && provider === LLMProvider.Gemini && (
                                          <span className="ml-2 text-xs text-gray-500">{t('settings_gemini_optimized')}</span>
                                        )}
                                        {cap === LLMCapability.Reasoning && provider === LLMProvider.DeepSeek && (
                                          <span className="ml-2 text-xs text-green-500">R1 Reasoning</span>
                                        )}
                                        {cap === LLMCapability.CacheOptimization && provider === LLMProvider.DeepSeek && (
                                          <span className="ml-2 text-xs text-blue-500">0.014¢/1K tokens</span>
                                        )}
                                      </div>
                                      <ToggleSwitch
                                        checked={capabilities[cap] || false}
                                        onChange={(checked) => handleCapabilityToggle(provider, cap, checked)}
                                      />
                                    </div>
                                  );
                                })}
                            </div>
                          </>
                        ) : (
                          /* Local provider: profile cards */
                          <div className="space-y-3">
                            {hookProfilesLoading ? (
                              <p className="text-xs text-gray-400 animate-pulse">Chargement des profils...</p>
                            ) : (
                              <>
                                {localProfiles.length === 0 && <p className="text-xs text-gray-500 italic">Aucun LLM local configuré.</p>}
                                {localProfiles.map((profile, index) => (
                                  <LocalLLMProfileCard
                                    key={profile.id || `new-${index}`}
                                    profile={profile}
                                    onChange={(updated) => handleProfileChange(index, updated)}
                                    onDelete={() => handleDeleteProfile(index)}
                                  />
                                ))}
                              </>
                            )}
                            <button
                              type="button"
                              onClick={handleAddProfile}
                              className="flex items-center gap-2 px-3 py-2 text-sm text-indigo-400 hover:text-indigo-300 hover:bg-gray-700/50 rounded-md border border-dashed border-indigo-600/50 hover:border-indigo-400 transition-colors w-full justify-center"
                            >
                              <PlusIcon width={14} height={14} />
                              Ajouter un LLM local
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-3 pt-6 mt-4 border-t border-gray-700">
            <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>
              {t('cancel')}
            </Button>
            <Button type="button" variant="primary" onClick={handleSave} disabled={isSaving}>
              {isSaving ? 'Enregistrement...' : t('save')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
