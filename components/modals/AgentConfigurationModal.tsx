import React, { useState, useMemo, useEffect } from 'react';
import { Button, ToggleSwitch } from '../UI';
import { CloseIcon } from '../Icons';
import { useDesignStore } from '../../stores/useDesignStore';
import { useRuntimeStore } from '../../stores/useRuntimeStore';
import { useLocalization } from '../../hooks/useLocalization';
import { useAuth } from '../../hooks/useAuth';
import { useNotifications } from '../../contexts/NotificationContext';
import {
  HistoryLimitKey,
  LLMProvider,
  LLMCapability,
  LLMConfig,
  OutputFormat,
  PersistenceConfig,
  defaultPersistenceConfig,
  LocalLLMProfile,
  ToolSelection,
  defaultWebSearchParams,
  normalizePersistenceConfig,
  sanitizePersistenceConfigForApi,
} from '../../types';
import { getLMStudioMergedModels, LMSTUDIO_STATIC_MODELS } from '../../services/lmStudioModelCatalog';
import { useLMStudioDetection } from '../../hooks/useLMStudioDetection';
import {
  createDefaultHistoryConfig,
  initializeHistoryConfig,
  validateAndRepairHistoryConfig,
  prepareHistoryConfigForSave,
} from '../../utils/historyConfigDefaults';
import { API_BASE_URL } from '../../config/api.config';
import { buildGovernanceHeaders } from '../../utils/governanceHeaders';
import { isLocalProvider, isLMStudio, isProviderUsable } from '../../utils/llmProviderUtils';
import { isAgentProviderUnavailable } from '../../utils/llm/providerAvailability';
import * as localLLMProfileService from '../../services/localLLMProfileService';
import { AgentPersistenceForm } from './AgentPersistenceForm';
import { FunctionSelector } from '../FunctionSelector';
import { LLMNativeFunctionsPanel } from '../LLMNativeFunctionsPanel';
import { useFunctionStore } from '../../stores/useFunctionStore';
import { deriveSelectedToolIds, normalizeToolSelections } from '../../services/toolSelectionResolver';
import { HISTORY_LIMIT_KEYS } from '../../services/historySynthesisPolicy';
import { getDisplayableNativeFunctions } from '../../utils/llmNativeFunctionCatalog';
import {
  buildCanonicalAgentInstanceConfiguration,
  createDefaultAgentInstanceConfiguration,
  type CanonicalAgentInstanceConfiguration,
} from '../../services/agentContractAdapters';
import TabIconNeon, { type AgentTabIconName } from '../agent-tabs/TabIconNeon';
import { useResolvedLLMConfig } from '../../hooks/useResolvedLLMConfig';
import { useModelCatalog } from '../../hooks/useModelCatalog';
import { LLMConfigForm, ModelDeprecatedBanner, InferredModelNotice, NormalizationAdjustmentsBanner, PrototypeSyncPanel } from '../llm';
import type { ConfigAdjustment } from '../../utils/llm/reconcileConfigWithDescriptor';
import { normalizeProviderId } from '../../utils/llm/providerId';
import { llmCapabilitiesFromDescriptor } from '../../utils/llm/descriptorCapabilities';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import {
  hasPrototypeLink,
  isFieldCustomized,
  markFieldCustomized,
  normalizeCustomizedFields,
  removeCustomizedField,
  resetFieldFromPrototype,
  syncConfigWithPrototype,
} from '../../utils/llm/prototypeSync';
import { CAPABILITIES_FIELD, resolveAgentCapabilities } from '../../utils/llm/resolveAgentCapabilities';
import { SearchableSelect } from '../ui/SearchableSelect';

type TabId = AgentTabIconName;

/** Option de modèle dans les <select> : id/name/isDynamic (statique ou détecté LMStudio), ou id brut. */
type ModelOption = string | { id: string; name?: string; isDynamic?: boolean };

// ⭐ Charte UX (Guides/40-ux/ELEMENTS.md, TabIconBlurNeon) : icônes d'onglets rendues par <TabIconNeon />
// (SVG inline uniforme, états défaut/hover/sélectionné pilotés par CSS, voir index.css .agent-tab-btn).

const EMPTY_LOCAL_LLM_PROFILES: LocalLLMProfile[] = [];
const DEFAULT_HISTORY_CONFIG = createDefaultHistoryConfig();
const getHistoryLimitLabelKey = (limitKey: HistoryLimitKey) => `history_limit_${limitKey}`;

function serializeToolSelection(selection: ToolSelection): string {
  const versionRef = selection.versionRef ?? {};

  return JSON.stringify({
    toolId: selection.toolId,
    versionTag: versionRef.versionTag ?? null,
    versionNumber: versionRef.versionNumber ?? null,
    workspaceId: versionRef.workspaceId ?? null,
  });
}

function areToolSelectionListsEquivalent(left: ToolSelection[], right: ToolSelection[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  const normalizedLeft = left.map(serializeToolSelection).sort();
  const normalizedRight = right.map(serializeToolSelection).sort();

  return normalizedLeft.every((entry, index) => entry === normalizedRight[index]);
}

/**
 * Modal de Configuration Enrichie par Instance
 *
 * Principe SOLID :
 * - Chaque instance a sa propre configuration (clone du prototype)
 * - Modifications isolées : pas d'impact sur le prototype d'origine
 * - Structure extensible : onglets futurs (Liens, Tâches, Logs, Erreurs)
 *
 * Rendu au niveau App.tsx pour affichage en vrai plein écran
 */
export const AgentConfigurationModal: React.FC<{ llmConfigs: LLMConfig[]; localLLMProfiles?: LocalLLMProfile[] }> = ({
  llmConfigs,
  localLLMProfiles = EMPTY_LOCAL_LLM_PROFILES,
}) => {
  const { t } = useLocalization();
  const { getResolvedInstance, updateInstanceConfig, updateAgentInstance } = useDesignStore();
  const { configModalInstanceId, setConfigModalInstanceId } = useRuntimeStore();
  const { user, accessToken } = useAuth();
  const { addNotification } = useNotifications();

  // US-J9-10 : catalogue `GET /api/llm/models` — descripteurs (plus de llmModels.ts)
  const { findDescriptor } = useModelCatalog();
  // Capabilities d'un modèle lues depuis le descripteur du catalogue
  const capabilitiesForModel = React.useCallback(
    (provider: LLMProvider, modelId: string): LLMCapability[] => {
      if (!modelId || isLocalProvider(provider)) return [];
      const descriptor = findDescriptor(normalizeProviderId(provider), modelId);
      return descriptor ? llmCapabilitiesFromDescriptor(descriptor) : [];
    },
    [findDescriptor],
  );

  // Tous les hooks DOIVENT être appelés avant les early returns
  const [activeTab, setActiveTab] = useState<TabId>('config');
  const [hasChanges, setHasChanges] = useState(false);
  const [editedName, setEditedName] = useState('');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  // US-J9-09 : detach-on-edit — champs personnalisés + version du prototype (état d'édition)
  const [editedCustomizedFields, setEditedCustomizedFields] = useState<string[]>([]);
  const [editedPrototypeVersion, setEditedPrototypeVersion] = useState<string | undefined>(undefined);

  const [selectedApplicationToolSelections, setSelectedApplicationToolSelections] = useState<ToolSelection[]>([]);
  const availableFunctions = useFunctionStore((state) => state.functions);

  // Récupérer l'instance et le prototype (peut être null)
  const resolved = configModalInstanceId ? getResolvedInstance(configModalInstanceId) : null;

  // Configuration initiale (utilisée uniquement pour l'initialisation du useState)
  const [editedConfig, setEditedConfig] = useState<CanonicalAgentInstanceConfiguration>(createDefaultAgentInstanceConfiguration());

  const [editedPersistenceConfig, setEditedPersistenceConfig] = useState<PersistenceConfig>(
    normalizePersistenceConfig(defaultPersistenceConfig),
  );

  // Synchronise editedConfig and editedName when instance changes
  useEffect(() => {
    if (!configModalInstanceId) return;

    const currentResolved = getResolvedInstance(configModalInstanceId);
    if (!currentResolved) return;

    const instanceConfig = currentResolved.instance.configuration_json;
    const prototypeConfig = currentResolved.prototype;

    // Initialize historyConfig with smart defaults
    const enabledProviders = Array.from(
      new Set([instanceConfig?.llmProvider || prototypeConfig.llmProvider, prototypeConfig.llmProvider, LLMProvider.Gemini]),
    ).filter(Boolean) as LLMProvider[];

    const historyConfigValue = instanceConfig?.historyConfig
      ? validateAndRepairHistoryConfig(instanceConfig.historyConfig, enabledProviders)
      : prototypeConfig.historyConfig
        ? validateAndRepairHistoryConfig(prototypeConfig.historyConfig, enabledProviders)
        : initializeHistoryConfig(undefined, enabledProviders);

    // Resolve LMStudio provider + local profile ID, with auto-assignment for legacy agents
    const resolvedLLMProvider = (instanceConfig?.llmProvider || prototypeConfig.llmProvider || 'openai') as LLMProvider;
    let resolvedLocalLLMProfileId = instanceConfig?.localLLMProfileId ?? prototypeConfig.localLLMProfileId ?? '';
    // Legacy LMStudio agent (created before multi-profile feature) has no profileId → auto-assign first enabled profile
    if (isLMStudio(resolvedLLMProvider) && !resolvedLocalLLMProfileId) {
      const firstEnabled = localLLMProfiles.find((p) => p.enabled);
      if (firstEnabled) resolvedLocalLLMProfileId = firstEnabled.id;
    }
    // Fix model: if LMStudio+profile is set but model is empty, fall back to profile.detectedModel
    const rawModel = instanceConfig?.model || prototypeConfig.model || '';
    const resolvedModel =
      !rawModel && isLMStudio(resolvedLLMProvider) && resolvedLocalLLMProfileId
        ? localLLMProfiles.find((p) => p.id === resolvedLocalLLMProfileId)?.detectedModel || ''
        : rawModel;

    const hydratedConfig = buildCanonicalAgentInstanceConfiguration(currentResolved.instance, prototypeConfig);

    const currentConfig: CanonicalAgentInstanceConfiguration = {
      ...createDefaultAgentInstanceConfiguration(),
      ...hydratedConfig,
      role: instanceConfig?.role || prototypeConfig.role || '',
      model: resolvedModel,
      llmProvider: resolvedLLMProvider,
      systemPrompt: instanceConfig?.systemPrompt || prototypeConfig.systemPrompt || '',
      tools: JSON.parse(JSON.stringify(hydratedConfig.tools)),
      outputConfig: instanceConfig?.outputConfig
        ? JSON.parse(JSON.stringify(instanceConfig.outputConfig))
        : prototypeConfig.outputConfig
          ? JSON.parse(JSON.stringify(prototypeConfig.outputConfig))
          : undefined,
      webSearchParams: JSON.parse(
        JSON.stringify(instanceConfig?.webSearchParams || prototypeConfig.webSearchParams || defaultWebSearchParams),
      ),
      // US-J9-14 : règle runtime unique — surcharge tracée (customizedFields ∋ 'capabilities')
      // ?? héritage prototype ?? descripteur du modèle courant
      capabilities: resolveAgentCapabilities(
        currentResolved.instance,
        prototypeConfig,
        findDescriptor(normalizeProviderId(resolvedLLMProvider), resolvedModel),
      ),
      // historyConfig always initialized with smart defaults
      historyConfig: historyConfigValue,
      localLLMProfileId: resolvedLocalLLMProfileId,
      position: currentResolved.instance.position,
      functionInheritance: instanceConfig?.functionInheritance,
      toolSelections: hydratedConfig.toolSelections,
      links: instanceConfig?.links || [],
      tasks: instanceConfig?.tasks || [],
      logs: instanceConfig?.logs || [],
      errors: instanceConfig?.errors || [],
    };

    setEditedConfig(currentConfig);
    setEditedName(currentResolved.instance.name);
    // US-J9-09 : migration lecture — absent = [] (comportement actuel)
    setEditedCustomizedFields(normalizeCustomizedFields(currentResolved.instance.customizedFields));
    setEditedPrototypeVersion(currentResolved.instance.prototypeVersion);

    const instancePersistence = currentResolved.instance.persistenceConfig;
    const prototypePersistence = prototypeConfig.persistenceConfig;
    setEditedPersistenceConfig(
      normalizePersistenceConfig({
        ...defaultPersistenceConfig,
        ...(prototypePersistence || {}),
        ...(instancePersistence || {}),
      }),
    );

    const fi = instanceConfig?.functionInheritance;
    const instanceToolSelections = normalizeToolSelections(instanceConfig?.toolSelections, undefined, availableFunctions);
    const overrideToolSelections = normalizeToolSelections(fi?.overrideToolSelections, fi?.overrideFunctionIds, availableFunctions);
    const prototypeToolSelections = normalizeToolSelections(
      currentResolved.prototype.toolSelections,
      currentResolved.prototype.functionIds,
      availableFunctions,
    );

    setSelectedApplicationToolSelections(
      instanceToolSelections.length > 0
        ? instanceToolSelections
        : overrideToolSelections.length > 0
          ? overrideToolSelections
          : prototypeToolSelections,
    );

    setHasChanges(false);
  }, [availableFunctions, configModalInstanceId, findDescriptor, getResolvedInstance, localLLMProfiles]);

  const prototypeToolSelections = useMemo(() => {
    if (!resolved) {
      return [];
    }

    return normalizeToolSelections(resolved.prototype.toolSelections, resolved.prototype.functionIds, availableFunctions);
  }, [availableFunctions, resolved]);

  const activeApplicationFunctionCount = selectedApplicationToolSelections.length;
  const activeNativeProviderFunctions = useMemo(
    () => getDisplayableNativeFunctions(editedConfig.capabilities, editedConfig.llmProvider),
    [editedConfig.capabilities, editedConfig.llmProvider],
  );
  const availableNativeProviderCapabilities = useMemo(() => {
    if (!editedConfig.llmProvider || !editedConfig.model) {
      return [];
    }

    return capabilitiesForModel(editedConfig.llmProvider as LLMProvider, editedConfig.model);
  }, [editedConfig.llmProvider, editedConfig.model, capabilitiesForModel]);
  const functionTabBadgeCount = activeApplicationFunctionCount + activeNativeProviderFunctions.length;

  // Only initialize capabilities from model defaults when no explicit selection was saved.
  // Prototype and instance selections must stay authoritative for the Functions tab.
  useEffect(() => {
    if (!editedConfig.llmProvider || !editedConfig.model) return;
    if (Array.isArray(editedConfig.capabilities) && editedConfig.capabilities.length > 0) return;

    const newCapabilities = capabilitiesForModel(editedConfig.llmProvider as LLMProvider, editedConfig.model);

    if (newCapabilities.length === 0) {
      return;
    }

    setEditedConfig((prev) => {
      if (Array.isArray(prev.capabilities) && prev.capabilities.length > 0) {
        return prev;
      }

      return {
        ...prev,
        capabilities: newCapabilities,
      };
    });
  }, [editedConfig.capabilities, editedConfig.llmProvider, editedConfig.model, capabilitiesForModel]);

  // Early returns APRÈS tous les hooks
  if (!configModalInstanceId) return null;

  if (!resolved) {
    return (
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center">
        <div className="bg-gray-800 p-6 rounded-lg">
          <p className="text-red-400">{t('agentConfig_instanceNotFound')}</p>
          <Button onClick={() => setConfigModalInstanceId(null)} className="mt-4">
            {t('agentConfig_closeButton')}
          </Button>
        </div>
      </div>
    );
  }

  const { instance, prototype } = resolved;

  const handleSave = async () => {
    // 1. Sauvegarder le nom de l'agent (niveau instance, pas config)
    if (editedName !== instance.name) {
      updateAgentInstance(configModalInstanceId, { name: editedName });
    }

    updateAgentInstance(configModalInstanceId, { persistenceConfig: editedPersistenceConfig });

    // US-J9-09 : persistance detach-on-edit (champs optionnels, rétrocompatibles)
    updateAgentInstance(configModalInstanceId, {
      customizedFields: editedCustomizedFields,
      prototypeVersion: editedPrototypeVersion,
    });

    // Prepare configuration to save (preserve runtime data and validate history settings)
    // J8-SEC / US-SEC-05 : providers utilisables uniquement (hasApiKey côté serveur pour les cloud)
    const enabledProvidersList = llmConfigs.filter((c) => isProviderUsable(c)).map((c) => c.provider);
    const normalizedSelectedApplicationToolSelections = normalizeToolSelections(
      selectedApplicationToolSelections,
      undefined,
      availableFunctions,
    );
    const inheritsPrototypeApplicationFunctions = areToolSelectionListsEquivalent(
      normalizedSelectedApplicationToolSelections,
      prototypeToolSelections,
    );

    const configToSave = {
      ...editedConfig,
      historyConfig: prepareHistoryConfigForSave(editedConfig.historyConfig || {}, enabledProvidersList),
      functionInheritance: {
        inheritFromPrototype: inheritsPrototypeApplicationFunctions,
        overrideFunctionIds: inheritsPrototypeApplicationFunctions
          ? []
          : deriveSelectedToolIds(normalizedSelectedApplicationToolSelections),
        overrideToolSelections: inheritsPrototypeApplicationFunctions ? [] : normalizedSelectedApplicationToolSelections,
      },
      toolSelections: normalizedSelectedApplicationToolSelections,
      // Preserve runtime data (logs, errors, tasks, links)
      logs: instance.configuration_json?.logs || [],
      errors: instance.configuration_json?.errors || [],
      tasks: instance.configuration_json?.tasks || [],
      links: instance.configuration_json?.links || [],
    };

    // Update local store
    updateInstanceConfig(configModalInstanceId, configToSave);

    // Sync changes to backend
    if (user && instance.id && accessToken) {
      try {
        const persistenceConfigForApi = sanitizePersistenceConfigForApi(editedPersistenceConfig);
        const response = await fetch(`${API_BASE_URL}/api/agent-instances/${instance.id}`, {
          method: 'PUT',
          headers: buildGovernanceHeaders(accessToken, {
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({
            configuration_json: configToSave,
            name: editedName,
            persistenceConfig: persistenceConfigForApi,
            // US-J9-09 : detach-on-edit
            customizedFields: editedCustomizedFields,
            prototypeVersion: editedPrototypeVersion,
          }),
        });

        if (!response.ok) {
          const error = await response.json().catch(() => ({ error: 'Unknown error' }));
          addNotification({
            type: 'error',
            title: 'Erreur de sauvegarde',
            message: error.error || 'Impossible de synchroniser avec le serveur',
          });
        } else {
          // Read backend response and sync store with validated data
          const updatedInstance = await response.json();
          if (updatedInstance?.configuration_json) {
            updateInstanceConfig(configModalInstanceId, updatedInstance.configuration_json);
          }

          addNotification({
            type: 'success',
            title: 'Configuration sauvegardée',
            message: 'Les changements ont été synchronisés avec le serveur',
          });
        }
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Unknown error';
        addNotification({
          type: 'error',
          title: 'Erreur réseau',
          message: `Impossible de joindre le serveur: ${errorMsg}`,
        });
        console.error('[AgentConfigurationModal] Sync error:', err);
      }
    }

    setHasChanges(false);
    setConfigModalInstanceId(null); // Fermer le modal
  };

  const handleCancel = () => {
    if (hasChanges) {
      setShowCancelConfirm(true);
    } else {
      setConfigModalInstanceId(null); // Fermer le modal
    }
  };

  const handleConfirmCancel = () => {
    setShowCancelConfirm(false);
    setConfigModalInstanceId(null);
  };

  const handleDenyCancel = () => {
    setShowCancelConfirm(false);
  };

  const handleConfigChange = (field: string, value: unknown) => {
    setEditedConfig((prev) => ({ ...prev, [field]: value }));
    setHasChanges(true);
    // US-J9-09 : première modification d'un champ → champ « Personnalisé (Workflow) »
    if (resolved && hasPrototypeLink(resolved.instance)) {
      setEditedCustomizedFields((prev) => markFieldCustomized(prev, field));
    }
  };

  // US-J9-14 : re-dérivation des capabilities depuis le descripteur du modèle courant
  // (NON tracée dans customizedFields — ce n'est pas une surcharge utilisateur)
  const handleDeriveCapabilities = (capabilities: LLMCapability[]) => {
    setEditedConfig((prev) => ({ ...prev, capabilities }));
    setHasChanges(true);
  };

  // US-J9-09 : detach-on-edit — édition d'un paramètre LLM (champ `llmExecutionConfig.<param>`)
  const handleFieldEdited = (field: string) => {
    if (!resolved || !hasPrototypeLink(resolved.instance)) return;
    setEditedCustomizedFields((prev) => markFieldCustomized(prev, field));
    setHasChanges(true);
  };

  // US-J9-09 : « Réinitialiser selon le prototype » pour un champ
  const handleResetField = (field: string) => {
    if (!resolved) return;
    const { instance, prototype } = resolved;
    if (!hasPrototypeLink(instance)) return;
    setEditedConfig(
      (prev) =>
        resetFieldFromPrototype(prev, prototype as unknown as Record<string, unknown>, field) as CanonicalAgentInstanceConfiguration,
    );
    setEditedCustomizedFields((prev) => removeCustomizedField(prev, field));
    setHasChanges(true);
  };

  // US-J9-09 : « Synchroniser avec le prototype » — copie tous les champs du prototype
  // (copy-on-write), vide la liste des champs personnalisés, fige la nouvelle version
  const handleSyncWithPrototype = () => {
    if (!resolved) return;
    const { instance, prototype } = resolved;
    if (!hasPrototypeLink(instance)) return;
    const result = syncConfigWithPrototype(
      editedConfig as unknown as Record<string, unknown>,
      prototype as unknown as Record<string, unknown>,
    );
    setEditedConfig(result.config as CanonicalAgentInstanceConfiguration);
    setEditedCustomizedFields(result.customizedFields);
    setEditedPrototypeVersion(result.prototypeVersion);
    setHasChanges(true);
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center">
      <div className="w-full h-full max-w-6xl bg-gray-800 rounded-lg shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-700 bg-gray-900/50 rounded-t-lg">
          <div className="flex items-center space-x-3">
            <div className={`w-3 h-3 rounded-full ${hasChanges ? 'bg-yellow-400 animate-pulse' : 'bg-cyan-400'}`}></div>
            <h2 className="text-xl font-semibold text-white">⚙️ {editedName || instance.name}</h2>
            <span className="text-sm text-gray-400">
              ({editedConfig.model} • {editedConfig.llmProvider})
            </span>
          </div>

          <Button variant="ghost" onClick={handleCancel} className="p-2 h-10 w-10 text-gray-400 hover:text-white hover:bg-gray-700">
            <CloseIcon width={20} height={20} />
          </Button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-700 bg-gray-900/30">
          <TabButton active={activeTab === 'config'} onClick={() => setActiveTab('config')} tabId="config">
            {t('agentConfig_tab_config')}
          </TabButton>
          <TabButton active={activeTab === 'historique'} onClick={() => setActiveTab('historique')} tabId="historique">
            {t('agentConfig_tab_history')}
          </TabButton>
          <TabButton
            active={activeTab === 'fonctions'}
            onClick={() => setActiveTab('fonctions')}
            badge={functionTabBadgeCount || undefined}
            tabId="fonctions"
          >
            {t('agentConfig_tab_functions')}
          </TabButton>
          <TabButton active={activeTab === 'formatage'} onClick={() => setActiveTab('formatage')} tabId="formatage">
            {t('agentConfig_tab_formatting')}
          </TabButton>
          <TabButton active={activeTab === 'persistence'} onClick={() => setActiveTab('persistence')} tabId="persistence">
            {t('agentConfig_tab_persistence')}
          </TabButton>
          <TabButton active={activeTab === 'links'} onClick={() => setActiveTab('links')} badge={editedConfig.links?.length} tabId="links">
            {t('agentConfig_tab_links')}
          </TabButton>
          <TabButton active={activeTab === 'tasks'} onClick={() => setActiveTab('tasks')} badge={editedConfig.tasks?.length} tabId="tasks">
            {t('agentConfig_tab_tasks')}
          </TabButton>
          <TabButton active={activeTab === 'logs'} onClick={() => setActiveTab('logs')} badge={editedConfig.logs?.length} tabId="logs">
            {t('agentConfig_tab_logs')}
          </TabButton>
          <TabButton
            active={activeTab === 'errors'}
            onClick={() => setActiveTab('errors')}
            badge={editedConfig.errors?.length}
            tabId="errors"
          >
            {t('agentConfig_tab_errors')}
          </TabButton>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'config' && (
            <ConfigurationTab
              config={editedConfig}
              onChange={handleConfigChange}
              llmConfigs={llmConfigs}
              localLLMProfiles={localLLMProfiles}
              agentName={editedName}
              onNameChange={(name) => {
                setEditedName(name);
                setHasChanges(true);
              }}
              t={t}
              prototypeSync={{
                show: hasPrototypeLink(instance),
                prototypeName: prototype.name,
                customizedFields: editedCustomizedFields,
                onSync: handleSyncWithPrototype,
                onFieldEdited: handleFieldEdited,
                onResetField: handleResetField,
              }}
              onDeriveCapabilities={handleDeriveCapabilities}
            />
          )}

          {activeTab === 'historique' && <HistoryTab config={editedConfig} onChange={handleConfigChange} llmConfigs={llmConfigs} t={t} />}

          {activeTab === 'fonctions' && (
            <FunctionsTab
              selectedApplicationToolSelections={selectedApplicationToolSelections}
              llmProvider={editedConfig.llmProvider}
              model={editedConfig.model}
              capabilities={editedConfig.capabilities || []}
              availableCapabilities={availableNativeProviderCapabilities}
              onApplicationToolsChange={(toolSelections) => {
                setSelectedApplicationToolSelections(toolSelections);
                setHasChanges(true);
              }}
              onProviderCapabilitiesChange={(capabilities) => handleConfigChange('capabilities', capabilities)}
            />
          )}

          {activeTab === 'formatage' && <FormattingTab config={editedConfig} onChange={handleConfigChange} t={t} />}

          {activeTab === 'persistence' && (
            <div className="space-y-4">
              <div className="bg-gray-700/50 p-3 rounded-lg mb-4">
                <p className="text-gray-300 text-sm">
                  <span className="text-cyan-400 font-medium">💾 Configuration de sauvegarde</span>
                  <br />
                  Ces paramètres contrôlent ce qui sera automatiquement sauvegardé pour cette instance d'agent, y compris les images
                  générées et les médias uploadés.
                </p>
              </div>

              <AgentPersistenceForm
                config={editedPersistenceConfig}
                onChange={(newConfig) => {
                  setEditedPersistenceConfig(newConfig);
                  setHasChanges(true);
                }}
                disabled={false}
              />
            </div>
          )}

          {activeTab === 'links' && (
            <PlaceholderTab
              title={t('agentConfig_placeholder_links_title')}
              description={t('agentConfig_placeholder_links_desc')}
              icon="🔗"
            />
          )}

          {activeTab === 'tasks' && (
            <PlaceholderTab
              title={t('agentConfig_placeholder_tasks_title')}
              description={t('agentConfig_placeholder_tasks_desc')}
              icon="✅"
            />
          )}

          {activeTab === 'logs' && (
            <PlaceholderTab
              title={t('agentConfig_placeholder_logs_title')}
              description={t('agentConfig_placeholder_logs_desc')}
              icon="📋"
              items={editedConfig.logs}
            />
          )}

          {activeTab === 'errors' && (
            <PlaceholderTab
              title={t('agentConfig_placeholder_errors_title')}
              description={t('agentConfig_placeholder_errors_desc')}
              icon="❌"
              items={editedConfig.errors}
            />
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-gray-700 bg-gray-900/30 p-4 flex justify-between items-center">
          <div className="text-sm text-gray-400">
            Prototype source : <span className="text-cyan-400 font-mono">{prototype.name}</span>
          </div>

          <div className="flex space-x-2">
            <Button variant="ghost" onClick={handleCancel} className="px-6 py-2">
              {t('agentConfig_cancelButton')}
            </Button>
            <Button
              onClick={handleSave}
              disabled={
                !hasChanges ||
                (isLMStudio(editedConfig.llmProvider as LLMProvider) && !!editedConfig.localLLMProfileId && !editedConfig.model)
              }
              className="px-6 py-2 bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t('agentConfig_saveButton')}
            </Button>
          </div>
        </div>
      </div>

      {/* Modal de confirmation d'abandon */}
      {showCancelConfirm && (
        <div className="fixed inset-0 bg-black/70 z-[60] flex items-center justify-center">
          <div className="bg-gray-800 rounded-lg shadow-2xl border border-gray-700 p-6 max-w-md">
            <h3 className="text-lg font-semibold text-white mb-4">{t('agentConfig_confirmCancel_title')}</h3>
            <div className="flex justify-end space-x-3 mt-6">
              <Button variant="ghost" onClick={handleDenyCancel} className="px-4 py-2">
                {t('agentConfig_confirmCancel_no')}
              </Button>
              <Button onClick={handleConfirmCancel} className="px-4 py-2 bg-red-600 hover:bg-red-700">
                {t('agentConfig_confirmCancel_yes')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Tab Button Component
// ⭐ L'icône TabIconNeon est au-dessus du libellé ; ses états (défaut / hover / actif)
// sont pilotés par les classes .agent-tab-btn / .tab-active + :hover (voir index.css).
const TabButton: React.FC<{
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  badge?: number;
  tabId: TabId;
}> = ({ active, onClick, children, badge, tabId }) => (
  <button
    onClick={onClick}
    className={`
      agent-tab-btn inline-flex flex-col items-center px-4 py-2 font-medium transition-colors relative
      ${
        active
          ? 'tab-active text-cyan-400 border-b-2 border-cyan-400 bg-gray-800/50'
          : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/30'
      }
    `}
  >
    <TabIconNeon name={tabId} className="w-10 h-10 mb-1 flex-shrink-0" data-testid={`tab-icon-${tabId}`} />
    <span className="inline-flex items-center">
      {children}
      {badge !== undefined && badge > 0 && <span className="ml-2 px-2 py-0.5 text-xs bg-cyan-600 text-white rounded-full">{badge}</span>}
    </span>
  </button>
);

// Configuration Tab Component
const ConfigurationTab: React.FC<{
  config: CanonicalAgentInstanceConfiguration;
  onChange: (field: string, value: unknown) => void;
  llmConfigs: LLMConfig[];
  localLLMProfiles: LocalLLMProfile[];
  agentName: string;
  onNameChange: (name: string) => void;
  t: (key: string) => string;
  // US-J9-09 : detach-on-edit (prototype vs instance) — optionnel, affiché si l'instance a un prototype
  prototypeSync?: {
    show: boolean;
    prototypeName?: string;
    customizedFields: string[];
    onSync: () => void;
    onFieldEdited: (field: string) => void;
    onResetField: (field: string) => void;
  };
  // US-J9-14 : re-dérivation non tracée des capabilities (changement de modèle sans surcharge)
  onDeriveCapabilities?: (capabilities: LLMCapability[]) => void;
}> = ({ config, onChange, llmConfigs, localLLMProfiles, agentName, onNameChange, t, prototypeSync, onDeriveCapabilities }) => {
  const { user: _user, accessToken } = useAuth();

  // US-J9-10 : catalogue `GET /api/llm/models` — listes de modèles + descripteurs (plus de llmModels.ts)
  const { modelsForProvider, findDescriptor } = useModelCatalog();
  // Capabilities d'un modèle lues depuis le descripteur du catalogue
  const capabilitiesForModel = React.useCallback(
    (provider: LLMProvider, modelId: string): LLMCapability[] => {
      if (!modelId || isLocalProvider(provider)) return [];
      const descriptor = findDescriptor(normalizeProviderId(provider), modelId);
      return descriptor ? llmCapabilitiesFromDescriptor(descriptor) : [];
    },
    [findDescriptor],
  );
  // Options de modèles d'un provider cloud depuis le catalogue (avec badges déprécié/inferred)
  const catalogModelOptions = React.useCallback(
    (provider: LLMProvider): ModelOption[] => {
      if (isLocalProvider(provider)) return LMSTUDIO_STATIC_MODELS.map((m) => ({ id: m.id, name: m.name }));
      return modelsForProvider(normalizeProviderId(provider)).map((descriptor: ModelDescriptor) => ({
        id: descriptor.id,
        name:
          (descriptor.displayName || descriptor.id) +
          (descriptor.status === 'deprecated' ? ` (${t('llmModelOption_deprecatedBadge')})` : '') +
          (descriptor.provenance === 'inferred' ? ` (${t('llmModelOption_inferredBadge')})` : ''),
      }));
    },
    [modelsForProvider, t],
  );

  // Transient detection states for inline model detection
  const [isDetectingLocalModel, setIsDetectingLocalModel] = useState(false);
  const [inlineDetectionError, setInlineDetectionError] = useState<string | null>(null);

  // Cloud providers only — local profiles are listed separately in the dropdown
  const availableProviders = useMemo(
    () => llmConfigs.filter((c) => isProviderUsable(c) && !isLocalProvider(c.provider)).map((c) => c.provider),
    [llmConfigs],
  );

  // US-J9-21 : provider de l'instance désactivé/sans clé → selects LLM/modèle grisés + hint
  // (le reste de la config reste lisible/modifiable ; jamais de substitution de provider)
  const providerUnavailable =
    !!config.llmProvider && !isLocalProvider(config.llmProvider) && isAgentProviderUnavailable(llmConfigs, config.llmProvider);

  // Composite select value: 'local:<id>' for local profiles, provider enum for cloud
  const providerSelectValue =
    isLMStudio(config.llmProvider) && config.localLLMProfileId ? `local:${config.localLLMProfileId}` : config.llmProvider || '';

  // LMStudio uses localEndpoint (plaintext URL); apiKey fallback for legacy records
  const lmStudioConfig = llmConfigs.find((c) => c.provider === LLMProvider.LMStudio);
  const lmStudioEndpoint = lmStudioConfig?.localEndpoint || lmStudioConfig?.apiKey;
  // useMemo ensures originalCapabilities tracks the current config (not stale from first mount)
  const originalCapabilities = useMemo(() => config.capabilities || [], [config.capabilities]);
  const [endpointChanged, setEndpointChanged] = useState(false);

  const [lmStudioDynamicModels, setLmStudioDynamicModels] = useState<ModelOption[]>([]);
  const [isLoadingLMStudioModels, setIsLoadingLMStudioModels] = useState(false);

  const {
    detection: lmStudioDetection,
    isDetecting: isDetectingLMStudio,
    redetect: redetectLMStudio,
  } = useLMStudioDetection({
    // Legacy endpoint only when no local profile is selected — profiles use inline detection
    endpoint: config.llmProvider === LLMProvider.LMStudio && !config.localLLMProfileId ? lmStudioEndpoint : undefined,
    autoDetect: false, // Ne pas auto-détecter au mount (agent déjà configuré)
    onSuccess: (detection) => {
      // Auto-update capabilities
      onChange('capabilities', detection.capabilities);
      setEndpointChanged(false);
    },
  });

  useEffect(() => {
    if (config.llmProvider === LLMProvider.LMStudio && lmStudioEndpoint && !config.localLLMProfileId) {
      setIsLoadingLMStudioModels(true);
      getLMStudioMergedModels(lmStudioEndpoint)
        .then((models) => {
          setLmStudioDynamicModels(models);
        })
        .catch(() => {
          setLmStudioDynamicModels([]);
        })
        .finally(() => setIsLoadingLMStudioModels(false));
    } else {
      setLmStudioDynamicModels([]);
    }
  }, [config.llmProvider, config.localLLMProfileId, lmStudioEndpoint]);

  // Détecter changement d'endpoint
  useEffect(() => {
    if (config.llmProvider === LLMProvider.LMStudio && !config.localLLMProfileId) {
      // Comparer endpoint actuel vs celui stocké dans config (si disponible)
      // Pour simplifier, on détecte si l'utilisateur change le provider vers LMStudio
      const hasDetection = !!lmStudioDetection;
      if (lmStudioEndpoint && !hasDetection) {
        setEndpointChanged(true);
      }
    } else {
      setEndpointChanged(false);
    }
  }, [config.llmProvider, config.localLLMProfileId, lmStudioEndpoint, lmStudioDetection]);

  // Comparer capabilities before/after
  const capabilityChanges = useMemo(() => {
    if (!lmStudioDetection) return { added: [], removed: [] };

    const newCaps = lmStudioDetection.capabilities;
    const oldCaps = originalCapabilities;

    return {
      added: newCaps.filter((cap) => !oldCaps.includes(cap)),
      removed: oldCaps.filter((cap) => !newCaps.includes(cap)),
    };
  }, [lmStudioDetection, originalCapabilities]);

  const hasCapabilityChanges = capabilityChanges.added.length > 0 || capabilityChanges.removed.length > 0;

  // Obtenir les modèles disponibles pour le provider sélectionné (catalogue pour le cloud)
  const availableModels = useMemo<ModelOption[]>(() => {
    if (!config.llmProvider) return [];

    if (config.llmProvider === LLMProvider.LMStudio && lmStudioDynamicModels.length > 0) {
      return lmStudioDynamicModels;
    }

    return catalogModelOptions(config.llmProvider as LLMProvider);
  }, [config.llmProvider, lmStudioDynamicModels, catalogModelOptions]);

  // Obtenir les capacités disponibles pour le modèle sélectionné (descripteur du catalogue)
  const modelCapabilities = useMemo(() => {
    if (!config.llmProvider || !config.model) return [];
    return capabilitiesForModel(config.llmProvider as LLMProvider, config.model);
  }, [config.llmProvider, config.model, capabilitiesForModel]);

  // US-J9-08 : config d'exécution résolue depuis le catalogue (descripteur) + reconcile au changement de modèle
  const resolvedLlm = useResolvedLLMConfig({
    providerId: config.llmProvider ? normalizeProviderId(config.llmProvider) : undefined,
    modelId: config.model || undefined,
    storedConfig: config.llmExecutionConfig,
  });
  const [reconcileAdjustments, setReconcileAdjustments] = useState<ConfigAdjustment[] | null>(null);
  const [adjustmentsAccepted, setAdjustmentsAccepted] = useState(false);

  const handleModelChange = (nextModelId: string) => {
    onChange('model', nextModelId);
    const result = resolvedLlm.reconcileToModel(nextModelId);
    onChange('llmExecutionConfig', result.config);
    setAdjustmentsAccepted(false);
    setReconcileAdjustments(result.adjustments.length > 0 ? result.adjustments : null);
    // US-J9-14 : sans surcharge tracée, re-dérivation des capabilities depuis le NOUVEAU
    // descripteur (jamais depuis l'ancien champ provider) — non tracée dans customizedFields
    if (!isFieldCustomized(prototypeSync?.customizedFields, CAPABILITIES_FIELD)) {
      const nextCapabilities = capabilitiesForModel(config.llmProvider as LLMProvider, nextModelId);
      if (nextCapabilities.length > 0) {
        onDeriveCapabilities?.(nextCapabilities);
      }
    }
  };

  const handleProviderChange = (value: string) => {
    if (value.startsWith('local:')) {
      const profileId = value.replace('local:', '');
      const profile = localLLMProfiles.find((p) => p.id === profileId);
      if (profile) {
        onChange('llmProvider', LLMProvider.LMStudio);
        onChange('localLLMProfileId', profileId);
        onChange('model', profile.detectedModel ?? '');
        setInlineDetectionError(null);
      }
      return;
    }
    // Cloud provider path
    const provider = value as LLMProvider;
    onChange('llmProvider', provider);
    onChange('localLLMProfileId', '');
    setInlineDetectionError(null);
    let models: ModelOption[] = [];
    if (provider === LLMProvider.LMStudio && lmStudioDynamicModels.length > 0) {
      models = lmStudioDynamicModels;
    } else {
      models = catalogModelOptions(provider);
    }
    const modelIds = models.map((m: ModelOption) => (typeof m === 'string' ? m : m.id));
    if (models.length > 0 && !modelIds.includes(config.model)) {
      onChange('model', modelIds[0]);
    }
  };

  // Inline model detection for local profiles
  const handleInlineDetect = async () => {
    const profile = localLLMProfiles.find((p) => p.id === config.localLLMProfileId);
    if (!profile) return;
    setIsDetectingLocalModel(true);
    setInlineDetectionError(null);
    try {
      const apiUrl = `${API_BASE_URL}/api/local-llm/detect-capabilities?endpoint=${encodeURIComponent(profile.endpoint)}`;
      const response = await fetch(apiUrl, {
        method: 'GET',
        // L1-3b (@09) : routes endpoints locaux en requireAuth — joindre le token quand dispo
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!result.healthy || !result.modelId) {
        setInlineDetectionError(result.error || t('agentForm_localModel_notDetected'));
        return;
      }
      onChange('model', result.modelId);
      if (accessToken) {
        void localLLMProfileService.updateProfile(
          profile.id,
          {
            name: profile.name,
            endpoint: profile.endpoint,
            capabilities: profile.capabilities as Record<string, boolean>,
            enabled: profile.enabled,
            detectedModel: result.modelId,
          },
          { useApi: true, token: accessToken },
        );
      }
    } catch (err: unknown) {
      setInlineDetectionError((err instanceof Error ? err.message : undefined) || t('agentForm_localModel_notDetected'));
    } finally {
      setIsDetectingLocalModel(false);
    }
  };

  const toggleCapability = (cap: LLMCapability) => {
    // Chat is mandatory and cannot be disabled
    if (cap === LLMCapability.Chat) return;

    const current = config.capabilities || [];
    const updated = current.includes(cap) ? current.filter((c: LLMCapability) => c !== cap) : [...current, cap];
    onChange('capabilities', updated);
  };

  // Ensure Chat is always present in displayed capability list.
  // Spec UX QA 2026-12-07 : tri alphabétique FR des options (Chat obligatoire en tête).
  const displayCapabilities = useMemo(() => {
    const caps = [...modelCapabilities];
    const chatFirst = caps.includes(LLMCapability.Chat) ? [LLMCapability.Chat] : [];
    const rest = caps.filter((cap) => cap !== LLMCapability.Chat);
    return [...chatFirst, ...rest.sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true }))];
  }, [modelCapabilities]);

  return (
    <div className="space-y-6">
      {/* Identité de l'Agent */}
      <div className="bg-gray-900/50 p-4 rounded-lg border border-gray-700">
        <h3 className="text-lg font-semibold text-white mb-4">{t('agentConfig_identity_title')}</h3>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">{t('agentConfig_identity_nameLabel')}</label>
            <input
              type="text"
              value={agentName}
              onChange={(e) => onNameChange(e.target.value)}
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white focus:border-cyan-500 focus:outline-none"
              placeholder={t('agentConfig_identity_namePlaceholder')}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">{t('agentConfig_identity_roleLabel')}</label>
            <input
              type="text"
              value={config.role || ''}
              onChange={(e) => onChange('role', e.target.value)}
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white focus:border-cyan-500 focus:outline-none"
              placeholder={t('agentConfig_identity_rolePlaceholder')}
            />
          </div>
        </div>
      </div>

      {/* Configuration LLM */}
      <div className="bg-gray-900/50 p-4 rounded-lg border border-gray-700">
        <h3 className="text-lg font-semibold text-white mb-4">{t('agentConfig_llm_title')}</h3>

        <div className="grid grid-cols-2 gap-4">
          {/* Spec UX QA 2026-12-07 : select provider avec recherche + tri alphabétique FR */}
          <SearchableSelect
            id="agent-config-provider"
            label={t('agentConfig_llm_providerLabel')}
            value={providerSelectValue}
            onChange={(value) => handleProviderChange(value)}
            disabled={providerUnavailable}
            placeholder={!providerSelectValue ? t('agentConfig_llm_providerPlaceholder') : undefined}
            searchPlaceholder={t('agentConfig_llm_providerSearchPlaceholder')}
            selectClassName="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white focus:border-cyan-500 focus:outline-none disabled:opacity-50"
            inputClassName="w-full px-3 py-1.5 mb-1 bg-gray-800 border border-gray-600 rounded text-sm text-white placeholder-gray-400 focus:border-cyan-500 focus:outline-none disabled:opacity-50"
            options={[
              // Cloud providers
              ...availableProviders.map((provider) => ({ value: provider, label: provider })),
              // US-J9-21 : provider courant verrouillé affiché (option désactivée) — jamais substitué
              ...(providerUnavailable && !availableProviders.includes(config.llmProvider)
                ? [{ value: config.llmProvider, label: config.llmProvider, disabled: true }]
                : []),
              // Local LLM profiles
              ...localLLMProfiles.filter((p) => p.enabled).map((profile) => ({ value: `local:${profile.id}`, label: profile.name })),
            ]}
          />

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">
              {t('agentConfig_llm_modelLabel')}
              {config.llmProvider === LLMProvider.LMStudio && isLoadingLMStudioModels && !config.localLLMProfileId && (
                <span className="ml-2 text-xs text-cyan-400">⌛ Chargement modèles...</span>
              )}
            </label>
            {/* Local profile selected: show detectedModel or inline detection button */}
            {isLMStudio(config.llmProvider) && config.localLLMProfileId ? (
              <div className="space-y-2">
                {config.model ? (
                  <div className="w-full px-3 py-2 bg-gray-700 border border-green-600/50 rounded text-green-400 text-sm flex items-center gap-2">
                    ✅ <span className="font-mono truncate">{config.model}</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="w-full px-3 py-2 bg-gray-900/50 border border-red-500/50 rounded text-red-400 text-xs">
                      {t('agentForm_localModel_notDetected')}
                    </div>
                    <button
                      type="button"
                      onClick={handleInlineDetect}
                      disabled={isDetectingLocalModel}
                      className="w-full px-3 py-1.5 rounded text-sm font-medium transition-all duration-300 disabled:opacity-60 disabled:cursor-not-allowed"
                      style={{
                        background: isDetectingLocalModel
                          ? 'linear-gradient(90deg,rgba(6,182,212,0.3),rgba(59,130,246,0.3))'
                          : 'linear-gradient(90deg,#06b6d4,#3b82f6)',
                      }}
                    >
                      {isDetectingLocalModel ? `🔍 ${t('agentForm_localModel_detecting')}` : `🔍 ${t('agentForm_localModel_detect')}`}
                    </button>
                  </div>
                )}
                {config.model && (
                  <button
                    type="button"
                    onClick={handleInlineDetect}
                    disabled={isDetectingLocalModel}
                    className="text-xs text-cyan-400 hover:text-cyan-300 underline disabled:opacity-60"
                  >
                    {isDetectingLocalModel ? t('agentForm_localModel_detecting') : t('agentForm_localModel_redetect')}
                  </button>
                )}
                {inlineDetectionError && <p className="text-xs text-red-400">{inlineDetectionError}</p>}
              </div>
            ) : (
              /* Cloud / legacy LMStudio path — Spec UX QA 2026-12-07 : recherche + tri alphabétique FR */
              <SearchableSelect
                id="agent-config-model"
                value={config.model || ''}
                onChange={(value) => handleModelChange(value)}
                placeholder={!config.model ? t('agentConfig_llm_modelPlaceholder') : undefined}
                searchPlaceholder={t('agentConfig_llm_modelSearchPlaceholder')}
                disabled={!config.llmProvider || availableModels.length === 0 || isLoadingLMStudioModels || providerUnavailable}
                selectClassName="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white focus:border-cyan-500 focus:outline-none disabled:opacity-50"
                inputClassName="w-full px-3 py-1.5 mb-1 bg-gray-800 border border-gray-600 rounded text-sm text-white placeholder-gray-400 focus:border-cyan-500 focus:outline-none disabled:opacity-50"
                options={availableModels.map((model: ModelOption) => {
                  const modelId = typeof model === 'string' ? model : model.id;
                  const modelName = typeof model === 'string' ? model : model.name;
                  const isDynamic = typeof model === 'object' && model.isDynamic;
                  return {
                    value: modelId,
                    label: `${modelName ?? modelId}${!isDynamic && config.llmProvider === LLMProvider.LMStudio ? ' (Statique)' : ''}`,
                  };
                })}
              />
            )}
          </div>
        </div>

        {providerUnavailable && (
          <p data-testid="agent-config-provider-unavailable" className="mt-2 text-xs text-amber-300">
            {t('agentConfig_llm_providerUnavailableHint')}
          </p>
        )}

        <div className="mt-4">
          <label className="block text-sm font-medium text-gray-300 mb-2">{t('agentConfig_llm_systemPromptLabel')}</label>
          <textarea
            value={config.systemPrompt || ''}
            onChange={(e) => onChange('systemPrompt', e.target.value)}
            rows={8}
            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white font-mono text-sm resize-vertical focus:border-cyan-500 focus:outline-none"
            placeholder={t('agentConfig_llm_systemPromptPlaceholder')}
          />
        </div>

        {/* US-J9-08 : formulaire polymorphe piloté par le descripteur + bannières d'état */}
        {resolvedLlm.descriptor && (
          <div className="mt-4 flex flex-col gap-3" id="instance-llm-config-form" data-testid="instance-llm-config-form">
            {prototypeSync?.show && (
              <PrototypeSyncPanel
                prototypeName={prototypeSync.prototypeName}
                customizedCount={prototypeSync.customizedFields.length}
                onSync={prototypeSync.onSync}
              />
            )}
            <ModelDeprecatedBanner descriptor={resolvedLlm.descriptor} onMigrate={(target) => handleModelChange(target)} />
            <InferredModelNotice descriptor={resolvedLlm.descriptor} />
            {reconcileAdjustments && !adjustmentsAccepted && (
              <NormalizationAdjustmentsBanner
                model={resolvedLlm.descriptor.displayName || resolvedLlm.descriptor.id}
                adjustments={reconcileAdjustments}
                onAccept={() => setAdjustmentsAccepted(true)}
                onCorrect={() => {
                  // Correctif QA 2026-12-08 : « corriger » n'était pas câblé (no-op visuel).
                  // On garde la bannière visible et on amène l'utilisateur au formulaire
                  // LLM juste en dessous pour corriger manuellement la configuration.
                  setAdjustmentsAccepted(false);
                  const form = document.getElementById('instance-llm-config-form');
                  form?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  form?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
                }}
              />
            )}
            <LLMConfigForm
              variant="full"
              descriptor={resolvedLlm.descriptor}
              config={resolvedLlm.config}
              onChange={(next) => onChange('llmExecutionConfig', next)}
              customizedFields={prototypeSync?.customizedFields}
              onFieldEdited={prototypeSync?.onFieldEdited}
              onResetField={prototypeSync?.onResetField}
              // US-J9-16 : plafond de coût USD par instance (configuration_json.maxCostUsd)
              budgetCap={{
                value: typeof config.maxCostUsd === 'number' ? config.maxCostUsd : undefined,
                onChange: (value) => onChange('maxCostUsd', value),
              }}
            />
          </div>
        )}
      </div>

      {/* LMStudio Auto-Detection Panel — legacy mode only */}
      {config.llmProvider === LLMProvider.LMStudio && lmStudioEndpoint && (
        <div className="bg-gray-900/50 p-4 rounded-lg border border-gray-700">
          <h3 className="text-lg font-semibold text-white mb-4">🤖 Détection LMStudio</h3>

          {/* Alert: Endpoint Modifié ou Re-détection recommandée */}
          {endpointChanged && !lmStudioDetection && (
            <div
              className="mb-4 p-3 rounded-md"
              style={{
                background: 'rgba(251, 191, 36, 0.15)',
                border: '1px solid rgba(251, 191, 36, 0.5)',
                animation: 'pulse-warning 2s ease-in-out infinite',
              }}
            >
              <div className="flex items-center gap-2">
                <span className="text-yellow-400 text-xl">⚠️</span>
                <span className="text-yellow-300 font-semibold">Endpoint modifié ou modèle changé</span>
              </div>
              <p className="text-yellow-200 text-sm mt-1">Les capacités doivent être re-détectées pour garantir la compatibilité</p>
              <button
                onClick={redetectLMStudio}
                disabled={isDetectingLMStudio}
                className="mt-2 px-4 py-2 rounded-md text-sm font-medium transition-all duration-300"
                style={{
                  background: 'linear-gradient(90deg, #fbbf24, #f59e0b)',
                  border: '1px solid #fbbf24',
                  color: '#1f2937',
                  fontWeight: 'bold',
                  boxShadow: '0 0 15px rgba(251, 191, 36, 0.5)',
                  animation: 'laser-pulse 2s ease-in-out infinite',
                  cursor: isDetectingLMStudio ? 'not-allowed' : 'pointer',
                  opacity: isDetectingLMStudio ? 0.6 : 1,
                }}
              >
                🔄 Re-détecter maintenant
              </button>
            </div>
          )}

          {/* Skeleton UI pendant détection */}
          {isDetectingLMStudio && (
            <div className="space-y-3 relative">
              <div
                className="h-4 rounded"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(100, 100, 100, 0.3) 25%, rgba(150, 150, 150, 0.5) 50%, rgba(100, 100, 100, 0.3) 75%)',
                  backgroundSize: '200% 100%',
                  animation: 'skeleton-wave 1.5s ease-in-out infinite',
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-10 rounded-lg"
                    style={{
                      background:
                        'linear-gradient(90deg, rgba(100, 100, 100, 0.3) 25%, rgba(150, 150, 150, 0.5) 50%, rgba(100, 100, 100, 0.3) 75%)',
                      backgroundSize: '200% 100%',
                      animation: `skeleton-wave 1.5s ease-in-out infinite ${i * 0.2}s`,
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Comparaison Before/After si changements détectés */}
          {lmStudioDetection && hasCapabilityChanges && (
            <div
              className="mb-4 p-4 rounded-lg"
              style={{
                background: 'rgba(147, 51, 234, 0.1)',
                border: '1px solid rgba(147, 51, 234, 0.4)',
              }}
            >
              <h4 className="text-purple-400 mb-3 font-semibold">🔄 Changements Détectés</h4>

              <div className="grid grid-cols-2 gap-4">
                {/* Before (Removed Capabilities) */}
                {capabilityChanges.removed.length > 0 && (
                  <div>
                    <h5 className="text-red-400 text-sm mb-2">❌ Anciennes</h5>
                    <div className="space-y-1">
                      {capabilityChanges.removed.map((cap) => (
                        <div
                          key={cap}
                          className="px-2 py-1 rounded text-xs"
                          style={{
                            background: 'rgba(239, 68, 68, 0.1)',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            color: '#fca5a5',
                            textDecoration: 'line-through',
                          }}
                        >
                          {cap}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* After (Added Capabilities) */}
                {capabilityChanges.added.length > 0 && (
                  <div>
                    <h5 className="text-green-400 text-sm mb-2">✅ Nouvelles</h5>
                    <div className="space-y-1">
                      {capabilityChanges.added.map((cap) => (
                        <div
                          key={cap}
                          className="px-2 py-1 rounded text-xs"
                          style={{
                            background: 'rgba(34, 197, 94, 0.1)',
                            border: '1px solid rgba(34, 197, 94, 0.3)',
                            color: '#86efac',
                            animation: 'flash-green 1s ease-in-out 3',
                          }}
                        >
                          {cap}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Detected capabilities (same as AgentFormModal) */}
          {lmStudioDetection && !hasCapabilityChanges && (
            <div className="grid grid-cols-2 gap-3">
              {lmStudioDetection.capabilities.map((cap, index) => (
                <div
                  key={cap}
                  className="flex items-center gap-2 p-2.5 rounded-lg"
                  style={{
                    background: 'rgba(6, 182, 212, 0.1)',
                    border: '1px solid rgba(6, 182, 212, 0.3)',
                    animation: `capability-check 0.6s ease-out ${index * 0.15}s both`,
                    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
                  }}
                >
                  <span
                    className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center"
                    style={{
                      background: 'rgba(34, 197, 94, 0.3)',
                      border: '2px solid #4ade80',
                    }}
                  >
                    <span className="text-green-400 text-xs font-bold">✓</span>
                  </span>
                  <span className="text-cyan-300 text-sm font-medium">
                    {cap === LLMCapability.Chat && '💬 Chat'}
                    {cap === LLMCapability.FunctionCalling && '🛠️ Functions'}
                    {cap === LLMCapability.OutputFormatting && '📋 JSON'}
                    {cap === LLMCapability.URLAnalysis && '🔗 URL Analysis'}
                    {cap === LLMCapability.Embedding && '🧮 Embed'}
                    {cap === LLMCapability.ImageGeneration && '🎨 Images'}
                    {cap === LLMCapability.ImageModification && '🖼️ Image Edit'}
                    {cap === LLMCapability.WebSearch && '🔎 Web Search'}
                    {cap === LLMCapability.VideoGeneration && '🎬 Video'}
                    {cap === LLMCapability.MapsGrounding && '🗺️ Maps'}
                    {cap === LLMCapability.WebSearchGrounding && '🌐 Web Grounding'}
                    {cap === LLMCapability.OCR && '🔍 OCR'}
                    {!Object.values(LLMCapability).includes(cap) && cap}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Re-detect button (always visible) */}
          {lmStudioDetection && (
            <button
              onClick={redetectLMStudio}
              disabled={isDetectingLMStudio}
              className="mt-3 px-4 py-2 rounded-md text-sm font-medium transition-all duration-300"
              style={{
                background: 'linear-gradient(90deg, rgba(6, 182, 212, 0.2), rgba(59, 130, 246, 0.2))',
                border: '1px solid rgba(6, 182, 212, 0.5)',
                color: '#06b6d4',
                cursor: isDetectingLMStudio ? 'not-allowed' : 'pointer',
                opacity: isDetectingLMStudio ? 0.6 : 1,
              }}
              onMouseEnter={(e) => {
                if (!isDetectingLMStudio) {
                  e.currentTarget.style.boxShadow = '0 0 15px rgba(6, 182, 212, 0.6)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                }
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.boxShadow = 'none';
                e.currentTarget.style.transform = 'translateY(0)';
              }}
            >
              🔄 Re-détecter les capacités
            </button>
          )}
        </div>
      )}

      {/* Capacités (pour non-LMStudio providers) */}
      {config.llmProvider !== LLMProvider.LMStudio && (
        <div className="bg-gray-900/50 p-4 rounded-lg border border-gray-700">
          <h3 className="text-lg font-semibold text-white mb-4">{t('agentConfig_capabilities_title')}</h3>
          <div className="grid grid-cols-2 gap-3">
            {displayCapabilities.map((cap) => (
              <label
                key={cap}
                className={`flex items-center space-x-2 p-2 rounded ${
                  cap === LLMCapability.Chat ? 'cursor-not-allowed bg-gray-800/30' : 'cursor-pointer hover:bg-gray-800'
                }`}
              >
                <input
                  type="checkbox"
                  checked={config.capabilities?.includes(cap) || cap === LLMCapability.Chat || false}
                  onChange={() => toggleCapability(cap)}
                  disabled={cap === LLMCapability.Chat}
                  className={`w-4 h-4 rounded focus:ring-cyan-500 ${
                    cap === LLMCapability.Chat ? 'text-green-600 border-green-600 cursor-not-allowed' : 'text-cyan-600 border-gray-600'
                  }`}
                />
                <span className={`text-sm ${cap === LLMCapability.Chat ? 'text-green-400 font-semibold' : 'text-gray-300'}`}>
                  {cap}
                  {cap === LLMCapability.Chat && ' (obligatoire)'}
                </span>
              </label>
            ))}
          </div>
          {displayCapabilities.length === 0 && <p className="text-sm text-gray-500">{t('agentConfig_capabilities_empty')}</p>}
        </div>
      )}
    </div>
  );
};

// History Tab Component
const HistoryTab: React.FC<{
  config: CanonicalAgentInstanceConfiguration;
  onChange: (field: string, value: unknown) => void;
  llmConfigs: LLMConfig[];
  t: (key: string) => string;
}> = ({ config, onChange, llmConfigs, t }) => {
  // J8-SEC / US-SEC-05 : providers utilisables (hasApiKey côté serveur pour les cloud)
  const availableProviders = llmConfigs.filter((c) => isProviderUsable(c)).map((c) => c.provider);

  // US-J9-10 : catalogue `GET /api/llm/models` pour la liste des modèles d'historique (cloud)
  const { modelsForProvider } = useModelCatalog();

  const [lmStudioDynamicModelsHistory, setLmStudioDynamicModelsHistory] = useState<ModelOption[]>([]);
  const [isLoadingLMStudioModelsHistory, setIsLoadingLMStudioModelsHistory] = useState(false);
  // Alias local (const) pour bénéficier du narrowing dans les callbacks JSX ci-dessous
  const historyConfig = config.historyConfig;
  // LMStudio uses localEndpoint (plaintext URL); apiKey fallback for legacy records
  const lmStudioHistoryConfig = llmConfigs.find((c) => c.provider === LLMProvider.LMStudio);
  const lmStudioEndpoint = lmStudioHistoryConfig?.localEndpoint || lmStudioHistoryConfig?.apiKey;

  // Fetch modèles LMStudio si history provider est LMStudio
  useEffect(() => {
    if (historyConfig?.llmProvider === LLMProvider.LMStudio && lmStudioEndpoint) {
      setIsLoadingLMStudioModelsHistory(true);
      getLMStudioMergedModels(lmStudioEndpoint)
        .then((models) => setLmStudioDynamicModelsHistory(models))
        .catch(() => setLmStudioDynamicModelsHistory([]))
        .finally(() => setIsLoadingLMStudioModelsHistory(false));
    } else {
      setLmStudioDynamicModelsHistory([]);
    }
  }, [historyConfig?.llmProvider, lmStudioEndpoint]);

  const availableModels = useMemo<ModelOption[]>(() => {
    if (!historyConfig?.llmProvider) return [];

    if (historyConfig.llmProvider === LLMProvider.LMStudio && lmStudioDynamicModelsHistory.length > 0) {
      return lmStudioDynamicModelsHistory;
    }

    if (historyConfig.llmProvider === LLMProvider.LMStudio) {
      return LMSTUDIO_STATIC_MODELS.map((m) => ({ id: m.id, name: m.name }));
    }

    return modelsForProvider(normalizeProviderId(historyConfig.llmProvider as LLMProvider)).map((descriptor) => ({
      id: descriptor.id,
      name:
        (descriptor.displayName || descriptor.id) +
        (descriptor.status === 'deprecated' ? ` (${t('llmModelOption_deprecatedBadge')})` : '') +
        (descriptor.provenance === 'inferred' ? ` (${t('llmModelOption_inferredBadge')})` : ''),
    }));
  }, [historyConfig?.llmProvider, lmStudioDynamicModelsHistory, modelsForProvider, t]);

  const handleProviderChange = (provider: LLMProvider) => {
    let models: ModelOption[] = [];

    if (provider === LLMProvider.LMStudio && lmStudioDynamicModelsHistory.length > 0) {
      models = lmStudioDynamicModelsHistory;
    } else if (provider === LLMProvider.LMStudio) {
      models = LMSTUDIO_STATIC_MODELS.map((m) => ({ id: m.id, name: m.name }));
    } else {
      models = modelsForProvider(normalizeProviderId(provider)).map((d) => ({ id: d.id }));
    }

    const modelIds = models.map((m) => (typeof m === 'string' ? m : m.id));
    // Preserve existing history config when changing LLM provider
    onChange('historyConfig', {
      ...historyConfig,
      llmProvider: provider,
      model: modelIds[0] || '',
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-gray-900/50 p-4 rounded-lg border border-gray-700">
        <ToggleSwitch
          label={t('agentConfig_history_enableLabel')}
          checked={historyConfig?.enabled || false}
          onChange={(checked) => onChange('historyConfig', { ...historyConfig, enabled: checked })}
        />
        {historyConfig?.enabled && (
          <div className="mt-4 space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">{t('agentConfig_history_limitsLabel')}</label>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {HISTORY_LIMIT_KEYS.map((key) => {
                  const isEnabled = historyConfig?.enabledLimits?.[key] ?? DEFAULT_HISTORY_CONFIG.enabledLimits[key];
                  return (
                    <div key={key} className="rounded-md border border-gray-700 bg-gray-800/40 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <label className="text-xs font-medium text-gray-300">{t(getHistoryLimitLabelKey(key))}</label>
                        <label className="flex items-center gap-2 text-xs text-gray-400">
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            aria-label={`${t('history_limit_active')} ${t(getHistoryLimitLabelKey(key))}`}
                            onChange={(e) =>
                              onChange('historyConfig', {
                                ...historyConfig,
                                enabledLimits: {
                                  ...historyConfig.enabledLimits,
                                  [key]: e.target.checked,
                                },
                              })
                            }
                            className="h-4 w-4 rounded border-gray-500 bg-gray-700 text-indigo-500 focus:ring-indigo-500"
                          />
                          <span>{t('history_limit_active')}</span>
                        </label>
                      </div>
                      <input
                        type="number"
                        value={historyConfig.limits[key]}
                        onChange={(e) =>
                          onChange('historyConfig', {
                            ...historyConfig,
                            limits: { ...historyConfig.limits, [key]: parseInt(e.target.value, 10) || 0 },
                          })
                        }
                        disabled={!isEnabled}
                        className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">{t('agentConfig_history_synthesisLabel')}</label>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400">{t('agentConfig_history_llmProviderLabel')}</label>
                  <select
                    value={historyConfig?.llmProvider || 'gemini'}
                    onChange={(e) => handleProviderChange(e.target.value as LLMProvider)}
                    className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm mt-1"
                  >
                    {availableProviders.map((provider) => (
                      <option key={provider} value={provider}>
                        {provider}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400">
                    {t('agentConfig_history_llmModelLabel')}
                    {historyConfig?.llmProvider === LLMProvider.LMStudio && isLoadingLMStudioModelsHistory && (
                      <span className="ml-2 text-cyan-400">⌛</span>
                    )}
                  </label>
                  <select
                    value={historyConfig?.model || ''}
                    onChange={(e) => onChange('historyConfig', { ...historyConfig, model: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm mt-1"
                    disabled={isLoadingLMStudioModelsHistory}
                  >
                    {availableModels.map((model) => {
                      const modelId = typeof model === 'string' ? model : model.id;
                      const modelName = typeof model === 'string' ? model : model.name;
                      const isDynamic = typeof model === 'object' && model.isDynamic;
                      return (
                        <option key={modelId} value={modelId}>
                          {modelName} {!isDynamic && historyConfig?.llmProvider === LLMProvider.LMStudio ? '(Statique)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">{t('agentConfig_history_systemPromptLabel')}</label>
              <textarea
                value={historyConfig?.systemPrompt || ''}
                onChange={(e) => onChange('historyConfig', { ...historyConfig, systemPrompt: e.target.value })}
                rows={4}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm"
                placeholder="Résume la conversation de manière factuelle..."
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Functions Tab Component
const FunctionsTab: React.FC<{
  selectedApplicationToolSelections: ToolSelection[];
  llmProvider: LLMProvider;
  model?: string;
  capabilities: LLMCapability[];
  availableCapabilities: LLMCapability[];
  onApplicationToolsChange: (toolSelections: ToolSelection[]) => void;
  onProviderCapabilitiesChange: (capabilities: LLMCapability[]) => void;
}> = ({
  selectedApplicationToolSelections,
  llmProvider,
  model,
  capabilities,
  availableCapabilities,
  onApplicationToolsChange,
  onProviderCapabilitiesChange,
}) => {
  return (
    <div className="grid gap-6 xl:grid-cols-2 items-start">
      <div className="bg-gray-900/50 p-4 rounded-lg border border-gray-700 h-full">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-white">Fonctions natives/custom application</h3>
          <p className="mt-1 text-xs text-gray-400">
            Fonctions versionnees issues de Phil et persistees via toolSelections pour cette instance.
          </p>
        </div>

        <div className="max-h-[34rem] overflow-y-auto pr-2">
          <FunctionSelector selectedToolSelections={selectedApplicationToolSelections} onChangeToolSelections={onApplicationToolsChange} />
        </div>
      </div>

      <LLMNativeFunctionsPanel
        llmProvider={llmProvider}
        model={model}
        capabilities={capabilities}
        availableCapabilities={availableCapabilities}
        onChangeSelectedCapabilities={onProviderCapabilitiesChange}
        emptyMessage="Aucune fonction provider/cloud disponible pour cette configuration."
      />
    </div>
  );
};

// Formatting Tab Component
const FormattingTab: React.FC<{
  config: CanonicalAgentInstanceConfiguration;
  onChange: (field: string, value: unknown) => void;
  t: (key: string) => string;
}> = ({ config, onChange, t }) => {
  // Alias local (const) pour bénéficier du narrowing dans les callbacks JSX ci-dessous
  const outputConfig = config.outputConfig;
  const outputFormats: OutputFormat[] = [
    'json',
    'xml',
    'yaml',
    'shell',
    'powershell',
    'python',
    'html',
    'css',
    'javascript',
    'typescript',
    'php',
    'sql',
    'mysql',
    'mongodb',
  ];

  return (
    <div className="space-y-6">
      <div className="bg-gray-900/50 p-4 rounded-lg border border-gray-700">
        <ToggleSwitch
          label={t('agentConfig_formatting_enableLabel')}
          checked={outputConfig?.enabled || false}
          onChange={(checked) => onChange('outputConfig', { ...outputConfig, enabled: checked })}
        />
        {outputConfig?.enabled && (
          <div className="mt-4 space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">{t('agentConfig_formatting_formatLabel')}</label>
              <select
                value={outputConfig?.format || 'json'}
                onChange={(e) => onChange('outputConfig', { ...outputConfig, format: e.target.value as OutputFormat })}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white"
              >
                {outputFormats.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <div className="bg-gray-800/50 p-3 rounded">
              <p className="text-xs text-gray-400">💡 La sortie structurée force le LLM à générer du contenu dans le format spécifié.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Placeholder Tab Component
const PlaceholderTab: React.FC<{
  title: string;
  description: string;
  icon: string;
  items?: unknown[];
}> = ({ title, description, icon, items }) => (
  <div className="flex flex-col items-center justify-center h-full text-gray-400">
    <div className="text-6xl mb-4">{icon}</div>
    <h3 className="text-xl font-semibold text-white mb-2">{title}</h3>
    <p className="text-center max-w-md mb-4">{description}</p>
    {items && items.length > 0 && <div className="mt-4 text-sm">{items.length} élément(s) disponible(s)</div>}
    <div className="mt-6 px-4 py-2 bg-gray-700/50 rounded text-sm">🚧 Fonctionnalité à venir</div>
  </div>
);
