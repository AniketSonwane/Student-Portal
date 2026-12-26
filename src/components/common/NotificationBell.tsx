import React, { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { notificationService } from '../../services/notificationService';
import { PortalNotification } from '../../types/admin';

interface NotificationBellProps {
  className?: string;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({ className = '' }) => {
  const { user, isAuthenticated } = useAuth();
  const [notifications, setNotifications] = useState<PortalNotification[]>(() =>
    notificationService.getLocalNotifications()
  );
  const [, setReadTick] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return;

    setNotifications(notificationService.getLocalNotifications());

    const handleListChanged = (e: Event) => {
      const customEvt = e as CustomEvent<PortalNotification[]>;
      if (Array.isArray(customEvt.detail)) {
        setNotifications(customEvt.detail);
      } else {
        setNotifications(notificationService.getLocalNotifications());
      }
    };

    const handleReadChanged = () => {
      setReadTick((t) => t + 1);
    };

    window.addEventListener('portal_notifications_changed', handleListChanged);
    window.addEventListener('portal_notifications_read_changed', handleReadChanged);

    return () => {
      window.removeEventListener('portal_notifications_changed', handleListChanged);
      window.removeEventListener('portal_notifications_read_changed', handleReadChanged);
    };
  }, [isAuthenticated, user?.usn]);

  if (!isAuthenticated) return null;

  const unreadCount = notificationService.getUnreadCount(
    notifications,
    user?.usn,
    user?.current_semester
  );

  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent('portal:open-notifications'))}
      aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
      title={unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}` : 'Notifications'}
      className={`relative p-2 rounded-xl border border-slate-200 dark:border-[#282A3A] bg-white/90 dark:bg-[#141520] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-700 dark:text-slate-200 transition-all duration-150 active:scale-95 touch-manipulation cursor-pointer flex items-center justify-center min-h-[36px] min-w-[36px] ${className}`}
    >
      <Bell
        className={`w-4 h-4 transition-transform ${
          unreadCount > 0 ? 'text-[#8048A8] dark:text-[#D1A7FF]' : ''
        }`}
      />
      {unreadCount > 0 && (
        <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold leading-none flex items-center justify-center shadow-sm ring-2 ring-white dark:ring-[#0A0A0E]">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  );
};
