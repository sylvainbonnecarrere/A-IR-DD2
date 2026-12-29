import React, { useEffect, useRef } from 'react';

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

  // US-J10-E09 correctif : le contexte de notifications change d'identité à
  // chaque emission (setNotifications) — sans garde, l'effet ci-dessous
  // ré-émettait en boucle (« Maximum update depth exceeded », détecté par les
  // E2E Gate 1/Gate 2). Le garde `lastKeyRef` garantit qu'une même clé
  // d'état runtime n'est émise qu'une fois, indépendamment des re-renders.
  const lastKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!notify) return;
    if (!readStoredAuthDataForSession()?.accessToken) return;

    const causes = status && Array.isArray(status.causes) ? status.causes : [];
    const statusKey = status ? `${status.status ?? 'unknown'}:${causes.join(',')}:${status.mongoVersion ?? ''}` : 'none';
    if (lastKeyRef.current === statusKey) return;
    lastKeyRef.current = statusKey;

    if (status?.status === 'blocked') {
      const causeLabels = causes.map((cause) => {
        // Fix Mongo (branche vibe/j10-fix-mongo-min-version-7c3e, plan §7) :
        // la clé i18n interpole {min} — seuil dépendant du mode
        // (mongoMinimumMajor exposé par le statut, repli 7 = prod fail-closed).
        const base =
          cause === 'MONGO_VERSION_UNSUPPORTED'
            ? t(`j10_runtime_cause_${cause}`, 'Mongo < {min}.0', { min: status.mongoMinimumMajor ?? 7 })
            : t(`j10_runtime_cause_${cause}`, cause);
        return cause === 'MONGO_VERSION_UNSUPPORTED' && status.mongoVersion ? `${base} (${status.mongoVersion})` : base;
      });
      const causesLabel = causeLabels.length > 0 ? ` — ${causeLabels.join(', ')}` : '';
      notify.addNotification({
        id: 'runtime-blocked',
        type: 'error',
        tone: 'red',
        duration: 0, // persistant jusqu'à fermeture manuelle (v3 §2.2)
        title: t('j10_runtime_badge_blocked', 'Runtime bloqué'),
        message: `${t('j10_runtime_toast_blocked_message', 'Problème runtime détecté — consultez BOS → Monitoring Live.')}${causesLabel}`,
        // US-J10-E07 (WF-12) : lien COMPLET vers BOS → Monitoring Live (onglet 1).
        link: {
          label: t('j10_monitoring_live_link', 'Ouvrir Monitoring Live'),
          to: '/bos/monitoring-live?tab=overview',
        },
      });
    } else if (status) {
      // Problème résolu (ou statut non bloquant) : on retire le toast persistant.
      notify.removeNotification('runtime-blocked');
    }
  }, [notify, status, t]);

  return null;
};

export default RuntimeBlockedToast;
