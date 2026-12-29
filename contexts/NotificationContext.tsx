import React, { createContext, useContext, useState, useRef, ReactNode } from 'react';

// US-J10-E04 (audit v3 §2.2, §7) : toaster unifié — tones standardisées
// green/orange/red (+ blue pour l'info legacy), déduplication par id fixe
// (ex. 'workflow-save'), rouge persistant (duration: 0) et lien optionnel.

export type NotificationTone = 'green' | 'orange' | 'red' | 'blue';

interface NotificationLink {
  label: string;
  to: string;
}

interface Notification {
  id: string;
  type: 'success' | 'warning' | 'error' | 'info';
  tone?: NotificationTone;
  title: string;
  message: string;
  duration?: number; // Auto-dismiss time in ms, 0 = manual dismiss (persistant)
  link?: NotificationLink;
}

// L'id est optionnel à l'émission : une id fixe permet la déduplication
// (ex. 'workflow-save' : le toast précédent est remplacé, jamais empilé).
// `type` est déduit du `tone` si non fourni (convention Jalon 2).
export type NotificationInput = Omit<Notification, 'id' | 'type'> & { id?: string; type?: Notification['type'] };

interface NotificationContextType {
  notifications: Notification[];
  addNotification: (notification: NotificationInput) => string;
  removeNotification: (id: string) => void;
  clearAll: () => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};

/** Variante sans erreur hors provider (toasts désactivés silencieusement, ex. tests sans provider). */
export const useNotificationsOptional = () => useContext(NotificationContext) ?? null;

interface NotificationProviderProps {
  children: ReactNode;
}

export const NotificationProvider: React.FC<NotificationProviderProps> = ({ children }) => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const clearTimer = (id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  };

  const removeNotification = (id: string) => {
    clearTimer(id);
    setNotifications((prev) =>
      prev.some((notification) => notification.id === id) ? prev.filter((notification) => notification.id !== id) : prev,
    );
  };

  const scheduleDismiss = (id: string, duration: number) => {
    clearTimer(id); // une déduplication remplace le toast : l'ancien timer ne doit pas le fermer
    if (duration > 0) {
      const timer = setTimeout(() => {
        removeNotification(id);
      }, duration);
      timersRef.current.set(id, timer);
    }
  };

  const addNotification = (input: NotificationInput): string => {
    const id = input.id ?? `notification-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const duration = input.duration ?? 5000; // Default 5 seconds
    // US-J10-E04/E05 : `type` déduit du `tone` si non fourni (green→success, orange→warning, red→error, blue→info).
    const type: Notification['type'] =
      input.type ?? (input.tone === 'green' ? 'success' : input.tone === 'orange' ? 'warning' : input.tone === 'red' ? 'error' : 'info');
    const notification: Notification = { ...input, id, type, duration };
    setNotifications((prev) => {
      const exists = prev.some((n) => n.id === id);
      if (exists) {
        // Déduplication sur id fixe : mise à jour du toast existant.
        return prev.map((n) => (n.id === id ? { ...n, ...notification } : n));
      }
      return [...prev, notification];
    });
    scheduleDismiss(id, duration);
    return id;
  };

  const clearAll = () => {
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current.clear();
    setNotifications([]);
  };

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        addNotification,
        removeNotification,
        clearAll,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};
