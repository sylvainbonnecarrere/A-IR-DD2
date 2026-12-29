import React, { useEffect, useState } from 'react';
import { useNotifications, type NotificationTone } from '../contexts/NotificationContext';
import { CloseIcon } from './Icons';

// US-J10-E04 (audit v3 §2.2) : toaster unifié.
// - Ancrage : haut droite, immédiatement SOUS le header (id "app-header",
//   Header + bandeau « Workflow Actuel »), jamais au-dessus ;
// - Code couleur standardisé : green / orange / red (+ blue pour l'info legacy) ;
// - data-type et data-testid "notification-toast" conservés pour non-régression.

const CheckIcon = () => (
  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
    <path
      fillRule="evenodd"
      d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
      clipRule="evenodd"
    />
  </svg>
);

const ExclamationIcon = () => (
  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
    <path
      fillRule="evenodd"
      d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
      clipRule="evenodd"
    />
  </svg>
);

const XCircleIcon = () => (
  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
    <path
      fillRule="evenodd"
      d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414-1.414L10 8.586l1.293-1.293a1 1 0 011.414 1.414L11.414 10l1.293 1.293a1 1 0 01-1.414 1.414L10 11.414l-1.293 1.293a1 1 0 01-1.414-1.414L8.586 10 7.293 8.707a1 1 0 011.414-1.414L10 8.586z"
      clipRule="evenodd"
    />
  </svg>
);

const InfoIcon = () => (
  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
    <path
      fillRule="evenodd"
      d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
      clipRule="evenodd"
    />
  </svg>
);

const TYPE_TO_TONE: Record<string, NotificationTone> = {
  success: 'green',
  warning: 'orange',
  error: 'red',
  info: 'blue',
};

const TONE_STYLES: Record<NotificationTone, { container: string; icon: string; IconComponent: React.FC }> = {
  green: { container: 'bg-green-900 border-green-500 text-green-100', icon: 'text-green-400', IconComponent: CheckIcon },
  orange: { container: 'bg-orange-900 border-orange-500 text-orange-100', icon: 'text-orange-400', IconComponent: ExclamationIcon },
  red: { container: 'bg-red-900 border-red-500 text-red-100', icon: 'text-red-400', IconComponent: XCircleIcon },
  blue: { container: 'bg-blue-900 border-blue-500 text-blue-100', icon: 'text-blue-400', IconComponent: InfoIcon },
};

export const NotificationDisplay: React.FC = () => {
  const { notifications, removeNotification } = useNotifications();
  // US-J10-E04 : le toaster se place SOUS le header réel (#app-header =
  // Header + bandeau Workflow Actuel), mesuré à l'affichage — jamais de
  // masquage du header, et assertion WF-12 (y >= header bottom) garantie.
  const [top, setTop] = useState<number | null>(null);

  useEffect(() => {
    const compute = () => {
      const header = document.getElementById('app-header');
      if (header) {
        setTop(header.getBoundingClientRect().bottom + 12);
      }
    };
    compute();
    const header = document.getElementById('app-header');
    if (!header || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(compute);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  if (notifications.length === 0) return null;

  return (
    <div
      data-testid="notification-toasts"
      aria-live="polite"
      className="fixed right-4 z-50 space-y-2 max-w-sm"
      style={top !== null ? { top } : { top: 'calc(var(--header-height, 64px) + 12px)' }}
    >
      {notifications.map((notification) => {
        const tone: NotificationTone = notification.tone ?? TYPE_TO_TONE[notification.type] ?? 'blue';
        const styles = TONE_STYLES[tone];
        const IconComponent = styles.IconComponent;

        return (
          <div
            key={notification.id}
            role="alert"
            data-testid="notification-toast"
            data-type={notification.type}
            data-tone={tone}
            data-notification-id={notification.id}
            className={`
              ${styles.container}
              border rounded-lg p-4 shadow-lg
              animate-in slide-in-from-right-5 duration-300
              backdrop-blur-sm
            `}
          >
            <div className="flex items-start space-x-3">
              <div className={`${styles.icon} mt-0.5`}>
                <IconComponent />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-semibold text-sm">{notification.title}</h4>
                <p className="text-sm opacity-90 mt-1 whitespace-pre-line">{notification.message}</p>
                {notification.link && (
                  <a
                    href={notification.link.to}
                    data-testid="notification-toast-link"
                    className="inline-block mt-2 text-sm font-medium underline opacity-90 hover:opacity-100"
                  >
                    {notification.link.label}
                  </a>
                )}
              </div>
              <button
                onClick={() => removeNotification(notification.id)}
                aria-label="Fermer"
                className="text-current opacity-70 hover:opacity-100 transition-opacity ml-2"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
