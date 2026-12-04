/**
 * 🎯 COMPONENT: LLMConfigModal
 *
 * Directive SOLID: Checklist de conformité
 * ✅ Importe useLLMConfigs (JAMAIS fetch ou localStorage)
 * ✅ Récupère données du hook (getConfig)
 * ✅ Appelle actions du hook (updateConfig, deleteConfig)
 * ✅ Utilise isLoading du hook pour UX
 * ✅ Aucune logique de persistance dans ce composant
 */

import React, { useState, useEffect } from 'react';
import { isMaskedSecretValue } from '../../utils/llmProviderUtils';
import { useLLMConfigs } from '../../hooks/useLLMConfigs';
import { useLocalization } from '../../hooks/useLocalization';
import { useAuth } from '../../hooks/useAuth';

interface LLMConfigModalProps {
  provider: string;
  onClose: () => void;
  onSuccess?: () => void;
}

const _LLM_PROVIDERS = [
  'OpenAI',
  'Anthropic',
  'Gemini',
  'Mistral',
  'DeepSeek',
  'Grok',
  'Perplexity',
  'Qwen',
  'Kimi',
  'LLM local (on premise)',
];

export const LLMConfigModal: React.FC<LLMConfigModalProps> = ({ provider, onClose, onSuccess }) => {
  // 📌 DIRECTIVE SOLID: Utiliser le hook
  const { getConfig, updateConfig, deleteConfig, loading, error, clearError, testCredential, deleteCredential } = useLLMConfigs();
  const { t } = useLocalization();
  const { isAuthenticated } = useAuth();

  // Form state — J8-SEC / US-SEC-05 : la clé saisie est WRITE-ONLY (jamais réaffichée,
  // jamais persistée côté front en mode authentifié : POST /api/llm/credentials)
  const [formData, setFormData] = useState({
    apiKey: '',
    apiKeyConfirm: '',
    enabled: true,
    capabilities: {} as Record<string, boolean>,
  });
  const [existingStatus, setExistingStatus] = useState<{ hasApiKey: boolean; maskedHint?: string } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Charger la config existante (si modification)
  useEffect(() => {
    const loadConfig = async () => {
      try {
        const config = await getConfig(provider);
        if (config) {
          setFormData({
            apiKey: '', // ⚠️ Ne jamais afficher l'API key existante (write-only)
            apiKeyConfirm: '',
            enabled: config.enabled,
            capabilities: config.capabilities,
          });
          // J8-SEC : statut masqué uniquement (jamais la clé)
          setExistingStatus({ hasApiKey: !!config.hasApiKey, maskedHint: config.maskedHint });
        }
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Erreur chargement config');
      }
    };

    loadConfig();
  }, [provider, getConfig]);

  // Validation — J8-SEC : en mode authentifié avec une clé déjà enregistrée, la saisie
  // est optionnelle (on conserve la clé serveur si le champ est vide)
  const validateForm = (): boolean => {
    if (isAuthenticated && existingStatus?.hasApiKey && !formData.apiKey.trim()) {
      return true;
    }
    if (!formData.apiKey.trim()) {
      setFormError('API key requise');
      return false;
    }

    if (formData.apiKey !== formData.apiKeyConfirm) {
      setFormError('Les API keys ne correspondent pas');
      return false;
    }

    if (formData.apiKey.length < 10) {
      setFormError('API key invalide (trop courte)');
      return false;
    }

    return true;
  };

  // Submit
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!validateForm()) {
      return;
    }

    setIsLoading(true);

    try {
      // 📌 DIRECTIVE SOLID: Appeler l'action du hook (JAMAIS fetch direct).
      // J8-SEC / US-SEC-05 : en mode API, la clé est envoyée write-only à
      // POST /api/llm/credentials par le service (jamais renvoyée ni stockée ici).
      await updateConfig(provider, {
        apiKey: formData.apiKey.trim() || undefined,
        enabled: formData.enabled,
        capabilities: formData.capabilities,
      });

      // Succès — la clé saisie est effacée du state (write-only)
      setFormData({
        apiKey: '',
        apiKeyConfirm: '',
        enabled: true,
        capabilities: {},
      });
      setTestResult(null);

      onSuccess?.();
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur sauvegarde config');
    } finally {
      setIsLoading(false);
    }
  };

  // J8-SEC / US-SEC-05 : test write-only de la clé côté serveur (POST /api/llm/credentials/test)
  const handleTestKey = async () => {
    setFormError(null);
    setTestResult(null);
    const apiKey = formData.apiKey.trim();
    if (isAuthenticated && !apiKey && !existingStatus?.hasApiKey) {
      setFormError("Saisissez une clé à tester (ou sauvegardez d'abord).");
      return;
    }
    setIsTesting(true);
    try {
      const result = await testCredential(provider, apiKey && !isMaskedSecretValue(apiKey) ? apiKey : undefined);
      setTestResult(
        result.valid
          ? `✅ Clé valide côté serveur${result.maskedHint ? ` (${result.maskedHint})` : ''}`
          : `❌ Clé invalide côté serveur${result.maskedHint ? ` (${result.maskedHint})` : ''}`,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Test impossible');
    } finally {
      setIsTesting(false);
    }
  };

  // Delete
  const handleDelete = async () => {
    if (!window.confirm(`Supprimer la configuration ${provider} ?`)) {
      return;
    }

    setIsLoading(true);

    try {
      // 📌 DIRECTIVE SOLID: Appeler l'action du hook
      await deleteConfig(provider);
      // J8-SEC / US-SEC-05 : supprimer aussi la credential côté serveur (write-only)
      if (isAuthenticated) {
        await deleteCredential(provider).catch(() => undefined);
      }
      onSuccess?.();
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur suppression config');
    } finally {
      setIsLoading(false);
    }
  };

  const combinedLoading = isLoading || loading;
  const displayError = formError || error;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-lg p-6 w-full max-w-md">
        {/* Header */}
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-xl font-bold">Configuration {provider}</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 text-2xl">
            ×
          </button>
        </div>

        {/* Error Message */}
        {displayError && (
          <div className="mb-4 p-3 bg-red-100 text-red-700 rounded">
            <p className="text-sm">{displayError}</p>
            <button onClick={clearError} className="text-xs underline mt-1">
              Effacer
            </button>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* API Key Input — J8-SEC write-only : jamais réaffichée, jamais en localStorage (mode auth) */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Clé API</label>
            <input
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={formData.apiKey}
              onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })}
              placeholder={
                existingStatus?.hasApiKey ? `Clé enregistrée (${existingStatus.maskedHint ?? '••••'}) — saisir pour remplacer` : 'sk-...'
              }
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              disabled={combinedLoading}
            />
            {isAuthenticated && existingStatus?.hasApiKey && (
              <p className="text-xs text-green-600 mt-1">
                🔒 Clé chiffrée côté serveur ({existingStatus.maskedHint ?? 'enregistrée'}) — jamais renvoyée.
              </p>
            )}
            {isAuthenticated && (
              <button
                type="button"
                onClick={handleTestKey}
                disabled={combinedLoading || isTesting}
                className="mt-2 w-full bg-indigo-600 text-white py-1.5 rounded-md hover:bg-indigo-700 disabled:bg-gray-400 text-sm"
              >
                {isTesting ? 'Test en cours…' : 'Tester la clé (côté serveur)'}
              </button>
            )}
            {testResult && <p className="text-xs mt-1">{testResult}</p>}
          </div>

          {/* API Key Confirmation */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Confirmer la clé API</label>
            <input
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={formData.apiKeyConfirm}
              onChange={(e) => setFormData({ ...formData, apiKeyConfirm: e.target.value })}
              placeholder="sk-..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              disabled={combinedLoading}
            />
          </div>

          {/* Enabled Checkbox */}
          <div className="flex items-center">
            <input
              type="checkbox"
              id="enabled"
              checked={formData.enabled}
              onChange={(e) => setFormData({ ...formData, enabled: e.target.checked })}
              disabled={combinedLoading}
              className="h-4 w-4 text-blue-600"
            />
            <label htmlFor="enabled" className="ml-2 text-sm text-gray-700">
              Activer ce provider
            </label>
          </div>

          {/* Buttons */}
          <div className="flex gap-2 pt-4">
            <button
              type="submit"
              disabled={combinedLoading}
              className="flex-1 bg-blue-600 text-white py-2 rounded-md hover:bg-blue-700 disabled:bg-gray-400"
            >
              {combinedLoading ? t('button_save_loading') : t('save')}
            </button>

            <button
              type="button"
              onClick={handleDelete}
              disabled={combinedLoading}
              className="flex-1 bg-red-600 text-white py-2 rounded-md hover:bg-red-700 disabled:bg-gray-400"
            >
              {combinedLoading ? '...' : 'Supprimer'}
            </button>

            <button
              type="button"
              onClick={onClose}
              disabled={combinedLoading}
              className="flex-1 bg-gray-300 text-gray-800 py-2 rounded-md hover:bg-gray-400 disabled:bg-gray-200"
            >
              Annuler
            </button>
          </div>
        </form>

        {/* Info */}
        <div className="mt-4 p-3 bg-blue-50 rounded text-sm text-blue-700">
          <p>🔒 Votre clé API est chiffrée côté serveur (AES-256-GCM) et n'est jamais renvoyée au navigateur (write-only, J8-SEC).</p>
        </div>
      </div>
    </div>
  );
};
