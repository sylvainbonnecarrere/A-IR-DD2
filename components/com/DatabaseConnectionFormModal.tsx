/**
 * @file components/com/DatabaseConnectionFormModal.tsx
 * @description UX T2 + REPRISE — Modale de création/édition d'une connexion
 * base de données (COM). Modèle ARCHI AgentFormModal. **Test de connexion**
 * intégré avec résultat. Blocs en état local (POC) : le test de connexion BDD
 * est une validation locale simulée — la connexion réelle nécessite le backend
 * (US séparée). Zero-secret : le mot de passe n'est jamais affiché ni loggé.
 */

import React, { useEffect, useState } from 'react';

import { Modal, Button } from '../UI';
import { useLocalization } from '../../hooks/useLocalization';
import type { IConnectionItem } from './ConnectionListItem';

export interface DatabaseConnectionFormData {
  name: string;
  provider: string;
  host: string;
  port: number;
  username: string;
  password: string;
}

interface DatabaseConnectionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: DatabaseConnectionFormData, existing?: IConnectionItem) => void;
  /** Connexion existante en édition (null = création). */
  connection?: IConnectionItem | null;
}

interface DbTestResult {
  ok: boolean;
  message: string;
}

const DB_PROVIDERS = [
  { id: 'postgresql', name: 'PostgreSQL', defaultPort: 5432 },
  { id: 'mysql', name: 'MySQL', defaultPort: 3306 },
  { id: 'mongodb', name: 'MongoDB', defaultPort: 27017 },
  { id: 'oracle', name: 'Oracle', defaultPort: 1521 },
  { id: 'mssql', name: 'SQL Server', defaultPort: 1433 },
];

export const DatabaseConnectionFormModal: React.FC<DatabaseConnectionFormModalProps> = ({ isOpen, onClose, onSave, connection }) => {
  const { t } = useLocalization();
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('postgresql');
  const [host, setHost] = useState('');
  const [port, setPort] = useState(5432);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<DbTestResult | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(connection?.name ?? '');
      setProvider(connection?.provider ?? 'postgresql');
      setHost(connection?.host ?? '');
      setPort(5432);
      setUsername('');
      setPassword('');
      setError(null);
      setTestResult(null);
    }
  }, [isOpen, connection]);

  const handleProviderChange = (providerId: string) => {
    setProvider(providerId);
    const p = DB_PROVIDERS.find((p) => p.id === providerId);
    if (p) setPort(p.defaultPort);
  };

  // Test de connexion (POC local) : validation du formulaire + résultat
  // simulé. La connexion réelle nécessite le backend (US séparée).
  const handleTestConnection = () => {
    if (testing) return;
    if (!host.trim()) {
      setError(t('com_db_host_required', "L'hôte est obligatoire."));
      return;
    }
    setTesting(true);
    setError(null);
    setTestResult(null);
    // Simulation POC : validation locale du host/port.
    setTimeout(() => {
      const portValid = port > 0 && port <= 65535;
      setTestResult({
        ok: portValid,
        message: portValid
          ? t(
              'com_db_test_ok_poc',
              `Connexion valide (POC local) — ${provider}://${host}:${port}. La connexion réelle nécessite le backend (US séparée).`,
            )
          : t('com_db_test_invalid_port', 'Port invalide.'),
      });
      setTesting(false);
    }, 400);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('com_db_name_required', 'Le nom est obligatoire.'));
      return;
    }
    if (!host.trim()) {
      setError(t('com_db_host_required', "L'hôte est obligatoire."));
      return;
    }
    onSave({ name: name.trim(), provider, host: host.trim(), port, username, password }, connection ?? undefined);
    onClose();
  };

  const inputClass =
    'w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white placeholder-gray-400 focus:outline-none focus:border-green-500 text-sm';
  const labelClass = 'block text-sm font-medium text-gray-300 mb-1';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={connection ? t('com_db_edit_title', 'Modifier la connexion BDD') : t('com_db_create_title', 'Nouvelle connexion BDD')}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4" data-testid="database-connection-form">
        <div>
          <label htmlFor="db-conn-name" className={labelClass}>
            {t('name', 'Nom')}
          </label>
          <input
            id="db-conn-name"
            data-testid="db-conn-name-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
            placeholder={t('com_db_name_placeholder', 'Ex. Base clients')}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="db-conn-provider" className={labelClass}>
              {t('com_db_provider', 'SGBD')}
            </label>
            <select
              id="db-conn-provider"
              data-testid="db-conn-provider-select"
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value)}
              className={inputClass}
            >
              {DB_PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="db-conn-port" className={labelClass}>
              {t('com_db_port', 'Port')}
            </label>
            <input
              id="db-conn-port"
              data-testid="db-conn-port-input"
              type="number"
              value={port}
              onChange={(e) => setPort(parseInt(e.target.value) || 0)}
              className={inputClass}
              min={1}
              max={65535}
            />
          </div>
        </div>

        <div>
          <label htmlFor="db-conn-host" className={labelClass}>
            {t('com_db_host', 'Hôte')}
          </label>
          <input
            id="db-conn-host"
            data-testid="db-conn-host-input"
            type="text"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            className={`${inputClass} font-mono`}
            placeholder="localhost"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="db-conn-username" className={labelClass}>
              {t('com_db_username', 'Utilisateur')}
            </label>
            <input
              id="db-conn-username"
              data-testid="db-conn-username-input"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={inputClass}
              autoComplete="off"
            />
          </div>
          <div>
            <label htmlFor="db-conn-password" className={labelClass}>
              {t('com_db_password', 'Mot de passe')}
            </label>
            <input
              id="db-conn-password"
              data-testid="db-conn-password-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
              autoComplete="new-password"
            />
          </div>
        </div>

        {error && (
          <div role="alert" data-testid="db-conn-form-error" className="text-sm text-red-300">
            {error}
          </div>
        )}

        {/* Test de connexion (REPRISE) : bouton + résultat. */}
        <div className="border-t border-gray-700 pt-3 space-y-2">
          <Button
            type="button"
            variant="outline"
            tone="green"
            onClick={handleTestConnection}
            disabled={testing || !host.trim()}
            data-testid="db-conn-test-button"
            className="w-full"
          >
            {testing ? t('com_db_testing', 'Test en cours…') : t('com_db_test_connection', 'Tester la connexion')}
          </Button>
          {testResult && (
            <div
              data-testid="db-conn-test-result"
              className={`rounded p-2 text-xs ${testResult.ok ? 'bg-green-950/40 text-green-200 border border-green-800/50' : 'bg-red-950/40 text-red-200 border border-red-800/50'}`}
            >
              {testResult.message}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('cancel', 'Annuler')}
          </Button>
          <Button type="submit" variant="primary" tone="green" data-testid="db-conn-save">
            {connection ? t('save', 'Enregistrer') : t('create', 'Créer')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default DatabaseConnectionFormModal;
