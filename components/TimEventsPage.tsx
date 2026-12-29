/**
 * @file components/TimEventsPage.tsx
 * @description UX T3 — Page TIM « Triggers & Webhooks » (route /tim/triggers).
 * Gestion des triggers/webhooks J10 UNIQUEMENT :
 * - `J10TriggersPanel` : liste, création, palette, actions runtime
 *   (armement/test, modification via modale TriggerEditModal sur le node,
 *   suppression) ;
 * - le formulaire V1 local (`EventPrototype` via
 *   `useProvisionalPrototypeCollection`) est SUPPRIMÉ — le domaine J10 est
 *   l'unique source (décision lot T1-T3).
 * /tim/scheduling reste dédié aux schedulers CRON (TimSchedulingPage).
 */

import React from 'react';

import { RobotId } from '../types';
import { useLocalization } from '../hooks/useLocalization';
import { ClockIcon } from './Icons';
import { RobotIndicator } from './RobotPageChrome';
import { J10TriggersPanel } from './workflow/J10TriggersPanel';

interface TimEventsPageProps {
  onNavigateToWorkflow?: () => void;
}

export const TimEventsPage: React.FC<TimEventsPageProps> = () => {
  const { t } = useLocalization();

  return (
    <div className="h-full flex flex-col bg-gray-900 text-gray-100" data-testid="tim-events-page">
      {/* Header */}
      <div className="p-4 border-b border-gray-700 flex-shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <ClockIcon className="w-6 h-6 text-red-400" />
            <div>
              <h1 className="text-xl font-bold text-white">{t('tim_triggers_title', 'Triggers & Webhooks')}</h1>
              <p className="text-gray-400 text-sm">{t('tim_triggers_description', 'Gestion des triggers et webhooks J10')}</p>
            </div>
          </div>
          {/* Robot Indicator (standard partagé, couleur TIM = rouge) */}
          <RobotIndicator color="red" robotId={RobotId.Tim} subtitle={t('temporal_specialist')} />
        </div>
      </div>

      {/* Panneau J10 : liste + création + palette + actions runtime */}
      <div className="flex-1 overflow-auto p-6">
        <J10TriggersPanel />
      </div>
    </div>
  );
};

export default TimEventsPage;
