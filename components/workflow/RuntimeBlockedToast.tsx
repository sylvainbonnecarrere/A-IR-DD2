import React, { useEffect } from 'react';

import { useJ10RuntimeStatusPolling, useJ10RuntimeStatusStore } from '../../hooks/useJ10RuntimeStatus';
import { useNotificationsOptional } from '../../contexts/NotificationContext';
import { readStoredAuthDataForSession } from '../../utils/authSessionService';
import { useLocalization } from '../../hooks/useLocalization';

/**
 * US-J10-E09 + US-J10-E04 (audit v3 §2.2, §4.1) : le badge runtime quitte le
 * header de la carte ; un **problème runtime est signalé par un toast ROUGE
 * PERSISTANT** sous le header (gate WF-12, placement validé au Jalon 1 — le
 * lien Monitoring Live sera branché au Jalon 4).
 *
 * Déduplication sur id fixe `runtime-blocked` ; le toast est retiré quand le
 * problème est résolu. Mode invité : aucune requête J10 (même règle que le
 * badge historique).
 */
export const RuntimeBlockedToast: React.FC = () => {
  const { t } = useLocalization();
  const notify = useNotificationsOptional();
  useJ10RuntimeStatusPolling();

  const status = useJ10RuntimeStatusStore((state) => state.status);

  useEffect(() => {
    if (!notify) return;
    if (!readStoredAuthDataForSession()?.accessToken) return;

    if (status?.status === 'blocked') {
      const causes =
        status.causes.length > 0
          ? ` — ${status.causes
              .map((cause) => {
                const base = t(`j10_runtime_cause_${cause}`, cause);
                return cause === 'MONGO_VERSION_UNSUPPORTED' && status.mongoVersion
                  ? `${base} (${status.mongoVersion})`
                  : base;
              })
              .join(', ')}`
          : '';
      notify.addNotification({
        id: 'runtime-blocked',
        type: 'error',
        tone: 'red',
        duration: 0, // persistant jusqu'à fermeture manuelle (v3 §2.2)
        title: t('j10_runtime_badge_blocked', 'Runtime bloqué'),
        message: `${t('j10_runtime_toast_blocked_message', 'Problème runtime détecté — consultez BOS → Monitoring Live.')}${causes}`,
      });
    } else if (status) {
      // Problème résolu (ou statut non bloquant) : on retire le toast persistant.
      notify.removeNotification('runtime-blocked');
    }
  }, [notify, status, t]);

  return null;
};

export default RuntimeBlockedToast;
