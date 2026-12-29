/**
 * @file components/ComApiPage.tsx
 * @description UX T1-T2 — Page COM « Connexions API » (route /com/connections).
 * Page simple de gestion des connexions API créées par l'utilisateur :
 * - blocs (cartes) sur la page principale avec boutons Modifier/Supprimer
 *   dans le header de chaque bloc (`ConnectionListItem`) ;
 * - création/modification EXCLUSIVEMENT en modales (`ApiConnectionFormModal`)
 *   — modèle ARCHI AgentFormModal ;
 * - données en mémoire locale (POC) — les blocs refléent les éléments réellement
 *   créés par l'utilisateur dans la session. Persistance backend trackée comme
 *   US séparée (hors lot T1-T3).
 * L'editeur HTTP / visualiseur de réponses du POC V1 n'est PAS conservé.
 */

import React, { useState } from 'react';

import { useLocalization } from '../hooks/useLocalization';
import { useNotifications } from '../contexts/NotificationContext';
import { PlusIcon } from './Icons';
import { Button } from './UI';
import { RobotIndicator } from './RobotPageChrome';
import { RobotId } from '../types';
import ConnectionListItem, { IConnectionItem } from './com/ConnectionListItem';
import ApiConnectionFormModal, { type ApiConnectionFormData } from './com/ApiConnectionFormModal';

interface ApiConnection extends IConnectionItem {
  id: string;
  method: string;
  url: string;
  format?: string;
  createdAt: string;
}

function newId(): string {
  return `api-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const ComApiPage: React.FC = () => {
  const { t } = useLocalization();
  const { addNotification } = useNotifications();

  // État en mémoire locale — vide au départ, les blocs sont ceux réellement
  // créés par l'utilisateur dans la session (pas de données de démo).
  const [connections, setConnections] = useState<ApiConnection[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ApiConnection | null>(null);

  const handleCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const handleEdit = (conn: ApiConnection) => {
    setEditing(conn);
    setFormOpen(true);
  };

  const handleDelete = (conn: ApiConnection) => {
    if (!window.confirm(t('com_api_delete_confirm', `Supprimer la connexion « ${conn.name} » ?`))) return;
    setConnections((current) => current.filter((c) => c.id !== conn.id));
    addNotification({
      type: 'success',
      title: t('com_api_deleted', 'Connexion supprimée'),
      message: conn.name,
      duration: 3000,
    });
  };

  const handleSave = (data: ApiConnectionFormData, existing?: IConnectionItem) => {
    if (existing) {
      setConnections((current) =>
        current.map((c) => (c.id === existing.id ? { ...c, name: data.name, method: data.method, url: data.url, format: data.format } : c)),
      );
      addNotification({ type: 'success', title: t('com_api_updated', 'Connexion mise à jour'), message: data.name, duration: 3000 });
    } else {
      const conn: ApiConnection = {
        id: newId(),
        name: data.name,
        method: data.method,
        url: data.url,
        format: data.format,
        createdAt: new Date().toISOString(),
        status: 'disconnected',
      };
      setConnections((current) => [...current, conn]);
      addNotification({ type: 'success', title: t('com_api_created', 'Connexion créée'), message: data.name, duration: 3000 });
    }
  };

  return (
    <div className="h-full flex flex-col bg-gray-900 text-gray-100" data-testid="com-api-page">
      {/* Header */}
      <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-green-400">{t('com_api_page_title', 'Connexions API')}</h1>
          <p className="text-gray-400 text-sm mt-1">{t('com_api_page_description', 'Gérez vos connexions API pour vos workflows')}</p>
        </div>
        <div className="flex items-center gap-3">
          <Button type="button" onClick={handleCreate} variant="primary" tone="green" data-testid="com-api-new-button">
            <PlusIcon className="w-4 h-4 inline mr-1" />
            {t('com_api_new', 'Nouvelle connexion')}
          </Button>
          <RobotIndicator color="green" robotId={RobotId.Com} />
        </div>
      </div>

      {/* Liste des connexions créées par l'utilisateur */}
      <div className="flex-1 overflow-auto p-6" data-testid="com-api-list">
        {connections.length === 0 ? (
          <div className="text-center text-gray-400 py-12" data-testid="com-api-empty">
            <p className="text-lg mb-2">{t('com_api_empty', 'Aucune connexion API pour le moment')}</p>
            <p className="text-sm">{t('com_api_empty_hint', 'Créez votre première connexion avec le bouton ci-dessus.')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {connections.map((conn) => (
              <ConnectionListItem
                key={conn.id}
                item={conn}
                isSelected={false}
                onSelect={() => {}}
                onEdit={() => handleEdit(conn)}
                onDelete={() => handleDelete(conn)}
                type="api"
              />
            ))}
          </div>
        )}
      </div>

      <ApiConnectionFormModal isOpen={formOpen} onClose={() => setFormOpen(false)} onSave={handleSave} connection={editing} />
    </div>
  );
};

export default ComApiPage;
