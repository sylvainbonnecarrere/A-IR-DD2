import React, { useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNotificationsOptional } from '../contexts/NotificationContext';
import { useLocalization } from '../hooks/useLocalization';
import { hasGuestNonSecretData, hasGuestSecrets } from '../utils/guestDataUtils';

/**
 * J8-SEC / US-SEC-08 : avertissement « session fermée » en mode guest.
 *
 * `sessionStorage` est scopé à l'onglet : si l'application est rouverte dans
 * un nouvel onglet, les données guest non secrètes (workflow, agents, settings
 * — restées en `localStorage` pour la reprise de session) sont présentes mais
 * les secrets (`sessionStorage`) ont disparu. On avertit alors l'utilisateur :
 * rouvrir dans le même onglet ou resaisir la clé API.
 *
 * Rendu : toast warning persistant (duration 0), affiché une seule fois.
 */
export const GuestSessionWarning: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const notifications = useNotificationsOptional();
  const { t } = useLocalization();
  const notifiedRef = useRef(false);

  useEffect(() => {
    // CI 2026-12-30 (PR #193) : ATTENDRE la RÉSOLUTION de l'authentification
    // (`isLoading`) avant d'évaluer. L'effet ENFANT s'exécute AVANT
    // l'hydratation du provider parent (AuthContext) : sans ce garde,
    // `isAuthenticated=false` initial + données guest non secrètes présentes en
    // localStorage au remount (`page.goto`) → FAUX POSITIF « session invitée
    // fermée » persistant (duration 0) qui intercepte les clics des boutons.
    if (isLoading || isAuthenticated || notifiedRef.current || !notifications) {
      return;
    }
    if (hasGuestNonSecretData() && !hasGuestSecrets()) {
      notifiedRef.current = true;
      notifications.addNotification({
        type: 'warning',
        title: t('guest_session_expired_title'),
        message: t('guest_session_expired_message'),
        duration: 0,
      });
    }
  }, [isAuthenticated, isLoading, notifications, t]);

  return null;
};

export default GuestSessionWarning;
