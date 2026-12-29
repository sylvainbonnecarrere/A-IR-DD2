import React from 'react';

import { useDesignStore } from '../stores/useDesignStore';
import { useLocalization } from '../hooks/useLocalization';
import { resolveActiveWorkflowId } from '../services/workflowIdResolver';

/**
 * US-J10-E03 (audit v3 §2.1) : bandeau global « Workflow Actuel : <Nom> » en
 * LECTURE SEULE, affiché dans le header de toutes les pages métier (hors
 * « Gérer ses workflows », exclu par App.tsx).
 *
 * Source canonique : design store (currentWorkflowId + workflows), résolu via
 * le même résolveur que App.tsx — aucune nouvelle source de vérité.
 * Le changement de workflow courant reste exclusivement centralisé dans
 * « Gérer ses workflows » : ce bandeau n'est pas un sélecteur.
 */
export const GlobalWorkflowBanner: React.FC = () => {
  const { t } = useLocalization();
  const currentWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflows = useDesignStore((state) => state.workflows);

  const workflowsList = Array.isArray(workflows) ? workflows : [];
  const resolvedId = resolveActiveWorkflowId({
    designWorkflowId: currentWorkflowId,
    designWorkflows: workflowsList,
  });
  const workflowName = resolvedId ? workflowsList.find((workflow) => workflow._id === resolvedId)?.name : null;

  return (
    <div
      data-testid="global-workflow-banner"
      className="flex items-center gap-2 px-4 py-1.5 border-b border-gray-800 bg-gray-900/80"
    >
      <span className="text-xs text-gray-500">{t('workflow.current', 'Workflow Actuel')}:</span>
      <span
        data-testid="global-workflow-current-name"
        className="text-sm font-medium text-yellow-400 truncate"
        title={workflowName ?? undefined}
      >
        {workflowName || t('workflow.noWorkflow', 'Aucun workflow sélectionné')}
      </span>
    </div>
  );
};

export default GlobalWorkflowBanner;
