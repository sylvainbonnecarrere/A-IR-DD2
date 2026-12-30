/**
 * @file components/TimEventsPage.tsx
 * @description UX T3 + H3 — Page TIM « Triggers & Webhooks » (route
 * /tim/triggers). Gestion des WEBHOOKS J10 uniquement :
 * - header avec bouton « Créer un webhook » à GAUCHE (à côté du titre),
 *   RobotIndicator Tim à droite ;
 * - `J10TriggersPanel` : blocs webhooks créés par l'utilisateur (nom +
 *   explication métier, URL publique copie/test, Ajouter au workflow,
 *   Modifier/Supprimer en icônes header) — SANS CRON (CRON = page
 *   Scheduling uniquement) et SANS jargon technique.
 * Le formulaire V1 local (EventPrototype) est SUPPRIMÉ — le domaine J10
 * est l'unique source.
 */

import React, { useState } from 'react';

import { RobotId } from '../types';
import { useLocalization } from '../hooks/useLocalization';
import { ClockIcon, PlusIcon } from './Icons';
import { Button } from './UI';
import { RobotIndicator } from './RobotPageChrome';
import { J10TriggersPanel } from './workflow/J10TriggersPanel';

interface TimEventsPageProps {
  onNavigateToWorkflow?: () => void;
}

export const TimEventsPage: React.FC<TimEventsPageProps> = () => {
  const { t } = useLocalization();
  // H3 : état de la modale de création remonté pour le bouton du header.
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div className="h-full flex flex-col bg-gray-900 text-gray-100" data-testid="tim-events-page">
      {/* Header : bouton Créer à GAUCHE + RobotIndicator Tim à DROITE (H3). */}
      <div className="p-4 border-b border-gray-700 flex-shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <ClockIcon className="w-6 h-6 text-red-400" />
            <div>
              <h1 className="text-xl font-bold text-white">{t('tim_triggers_title', 'Triggers & Webhooks')}</h1>
              <p className="text-gray-400 text-sm">{t('tim_triggers_description', 'Gestion des webhooks J10')}</p>
            </div>
          </div>
          {/* QA 2026-12-30 : UN SEUL bouton « Créer un webhook », placé à GAUCHE du bloc
              Robot Actuel (comme les autres pages) — les doublons du panneau et de
              l'état vide sont supprimés. */}
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="primary"
              tone="red"
              onClick={() => setCreateOpen(true)}
              data-testid="j10-webhook-create-header"
              className="flex items-center gap-2"
            >
              <PlusIcon className="w-4 h-4" />
              {t('j10_webhook_create', 'Créer un webhook')}
            </Button>
            {/* Robot Indicator (standard partagé, couleur TIM = rouge) */}
            <RobotIndicator color="red" robotId={RobotId.Tim} subtitle={t('temporal_specialist')} />
          </div>
        </div>
      </div>

      {/* Panneau webhooks (modale de création contrôlée depuis le header). */}
      <div className="flex-1 overflow-auto p-6">
        <J10TriggersPanel createOpen={createOpen} onCreateOpenChange={setCreateOpen} />
      </div>
    </div>
  );
};

export default TimEventsPage;
