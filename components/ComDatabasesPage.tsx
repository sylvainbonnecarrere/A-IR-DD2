/**
 * @file components/ComDatabasesPage.tsx
 * @description UX T1-T2 — Page COM « Connexions BDD » (route /com/databases).
 * Page simple de gestion des connexions bases de données créées par
 * l'utilisateur :
 * - blocs (cartes) sur la page principale avec boutons Modifier/Supprimer
 *   dans le header de chaque bloc (`ConnectionListItem`) ;
 * - création/modification EXCLUSIVEMENT en modales
 *   (`DatabaseConnectionFormModal`) — modèle ARCHI AgentFormModal ;
 * - données en mémoire locale (POC) — les blocs reflètent les éléments
 *   réellement créés par l'utilisateur dans la session. Persistance backend
 *   trackée comme US séparée (hors lot T1-T3).
 * L'explorateur de bases du POC V1 n'est PAS conservé.
 */

import React, { useState } from 'react';

import { useLocalization } from '../hooks/useLocalization';
import { useNotifications } from '../contexts/NotificationContext';
import { PlusIcon } from './Icons';
import { Button } from './UI';
import { RobotIndicator } from './RobotPageChrome';
import { RobotId } from '../types';
import ConnectionListItem, { IConnectionItem } from './com/ConnectionListItem';
import DatabaseConnectionFormModal, { type DatabaseConnectionFormData } from './com/DatabaseConnectionFormModal';

interface DatabaseConnection extends IConnectionItem {
  id: string;
  provider: string;
  host: string;
  port: number;
  createdAt: string;
}

function newId(): string {
  return `db-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const ComDatabasesPage: React.FC = () => {
  const { t } = useLocalization();
  const { addNotification } = useNotifications();

  // État en mémoire locale — vide au départ, les blocs sont ceux réellement
  // créés par l'utilisateur dans la session (pas de données de démo).
  const [connections, setConnections] = useState<DatabaseConnection[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DatabaseConnection | null>(null);

  const handleCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const handleEdit = (conn: DatabaseConnection) => {
    setEditing(conn);
    setFormOpen(true);
  };

  const handleDelete = (conn: DatabaseConnection) => {
    if (!window.confirm(t('com_db_delete_confirm', `Supprimer la connexion « ${conn.name} » ?`))) return;
    setConnections((current) => current.filter((c) => c.id !== conn.id));
    addNotification({
      type: 'success',
      title: t('com_db_deleted', 'Connexion supprimée'),
      message: conn.name,
      duration: 3000,
    });
  };

  const handleSave = (data: DatabaseConnectionFormData, existing?: IConnectionItem) => {
    if (existing) {
      setConnections((current) =>
        current.map((c) =>
          c.id === existing.id ? { ...c, name: data.name, provider: data.provider, host: data.host, port: data.port } : c,
        ),
      );
      addNotification({ type: 'success', title: t('com_db_updated', 'Connexion mise à jour'), message: data.name, duration: 3000 });
    } else {
      const conn: DatabaseConnection = {
        id: newId(),
        name: data.name,
        provider: data.provider,
        host: data.host,
        port: data.port,
        createdAt: new Date().toISOString(),
        status: 'disconnected',
      };
      setConnections((current) => [...current, conn]);
      addNotification({ type: 'success', title: t('com_db_created', 'Connexion créée'), message: data.name, duration: 3000 });
    }
  };

  return (
    <div className="h-full flex flex-col bg-gray-900 text-gray-100" data-testid="com-databases-page">
      {/* Header */}
      <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-green-400">{t('com_db_page_title', 'Connexions BDD')}</h1>
          <p className="text-gray-400 text-sm mt-1">{t('com_db_page_description', 'Gérez vos connexions bases de données')}</p>
        </div>
        <div className="flex items-center gap-3">
          <Button type="button" onClick={handleCreate} variant="primary" tone="green" data-testid="com-db-new-button">
            <PlusIcon className="w-4 h-4 inline mr-1" />
            {t('com_db_new', 'Nouvelle connexion')}
          </Button>
          <RobotIndicator color="green" robotId={RobotId.Com} />
        </div>
      </div>

      {/* Liste des connexions créées par l'utilisateur */}
      <div className="flex-1 overflow-auto p-6" data-testid="com-db-list">
        {connections.length === 0 ? (
          <div className="text-center text-gray-400 py-12" data-testid="com-db-empty">
            <p className="text-lg mb-2">{t('com_db_empty', 'Aucune connexion BDD pour le moment')}</p>
            <p className="text-sm">{t('com_db_empty_hint', 'Créez votre première connexion avec le bouton ci-dessus.')}</p>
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
                type="database"
              />
            ))}
          </div>
        )}
      </div>

      <DatabaseConnectionFormModal isOpen={formOpen} onClose={() => setFormOpen(false)} onSave={handleSave} connection={editing} />
    </div>
  );
};

export default ComDatabasesPage;
