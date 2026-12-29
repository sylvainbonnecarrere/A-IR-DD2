/**
 * @file components/com/ApiConnectionFormModal.tsx
 * @description UX T2 — Modale de création/édition d'une connexion API (COM).
 * Modèle ARCHI AgentFormModal : formulaire en modale, validation locale,
 * callbacks onSave/onClose. Données en mémoire locale (POC — persistance
 * backend trackée comme US séparée).
 */

import React, { useEffect, useState } from 'react';

import { Modal, Button } from '../UI';
import { useLocalization } from '../../hooks/useLocalization';
import type { IConnectionItem } from './ConnectionListItem';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD';
export type AuthType = 'none' | 'basic' | 'bearer' | 'header';

export interface ApiConnectionFormData {
  name: string;
  method: HttpMethod;
  url: string;
  format: string;
  authType: AuthType;
}

interface ApiConnectionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: ApiConnectionFormData, existing?: IConnectionItem) => void;
  /** Connexion existante en édition (null = création). */
  connection?: IConnectionItem | null;
}

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD'];
const AUTH_TYPES: AuthType[] = ['none', 'basic', 'bearer', 'header'];

export const ApiConnectionFormModal: React.FC<ApiConnectionFormModalProps> = ({ isOpen, onClose, onSave, connection }) => {
  const { t } = useLocalization();
  const [name, setName] = useState('');
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState('JSON');
  const [authType, setAuthType] = useState<AuthType>('none');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(connection?.name ?? '');
      setMethod((connection?.method as HttpMethod) ?? 'GET');
      setUrl(connection?.url ?? '');
      setFormat(connection?.format ?? 'JSON');
      setAuthType('none');
      setError(null);
    }
  }, [isOpen, connection]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('com_api_name_required', 'Le nom est obligatoire.'));
      return;
    }
    if (!url.trim()) {
      setError(t('com_api_url_required', "L'URL est obligatoire."));
      return;
    }
    onSave({ name: name.trim(), method, url: url.trim(), format, authType }, connection ?? undefined);
    onClose();
  };

  const inputClass =
    'w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white placeholder-gray-400 focus:outline-none focus:border-green-500 text-sm';
  const labelClass = 'block text-sm font-medium text-gray-300 mb-1';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={connection ? t('com_api_edit_title', 'Modifier la connexion API') : t('com_api_create_title', 'Nouvelle connexion API')}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4" data-testid="api-connection-form">
        <div>
          <label htmlFor="api-conn-name" className={labelClass}>
            {t('name', 'Nom')}
          </label>
          <input
            id="api-conn-name"
            data-testid="api-conn-name-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
            placeholder={t('com_api_name_placeholder', 'Ex. API clients')}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="api-conn-method" className={labelClass}>
              {t('com_api_method', 'Méthode')}
            </label>
            <select
              id="api-conn-method"
              data-testid="api-conn-method-select"
              value={method}
              onChange={(e) => setMethod(e.target.value as HttpMethod)}
              className={inputClass}
            >
              {HTTP_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="api-conn-format" className={labelClass}>
              {t('com_api_format', 'Format')}
            </label>
            <select
              id="api-conn-format"
              data-testid="api-conn-format-select"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              className={inputClass}
            >
              {['JSON', 'XML', 'CSV', 'TEXT'].map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="api-conn-url" className={labelClass}>
            {t('com_api_url', 'URL')}
          </label>
          <input
            id="api-conn-url"
            data-testid="api-conn-url-input"
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className={`${inputClass} font-mono`}
            placeholder="https://api.exemple.com/v1/..."
          />
        </div>

        <div>
          <label htmlFor="api-conn-auth" className={labelClass}>
            {t('com_api_auth', 'Authentification')}
          </label>
          <select
            id="api-conn-auth"
            data-testid="api-conn-auth-select"
            value={authType}
            onChange={(e) => setAuthType(e.target.value as AuthType)}
            className={inputClass}
          >
            {AUTH_TYPES.map((a) => (
              <option key={a} value={a}>
                {t(`com_api_auth_${a}`, a)}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div role="alert" data-testid="api-conn-form-error" className="text-sm text-red-300">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('cancel', 'Annuler')}
          </Button>
          <Button type="submit" variant="primary" tone="green" data-testid="api-conn-save">
            {connection ? t('save', 'Enregistrer') : t('create', 'Créer')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default ApiConnectionFormModal;
