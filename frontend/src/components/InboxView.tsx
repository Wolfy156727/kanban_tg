import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Inbox, Clock, User, CheckCircle2, MessageSquare, AlertCircle, Calendar, ArrowRight } from 'lucide-react';
interface Notification {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  meta: any;
  createdAt: string;
  actor: {
    firstName?: string;
    username?: string;
  };
  workspace: {
    name: string;
  };
}

import { API_BASE_URL } from '../shared/config/api';

const InboxView = ({ token, onSelectTask }: { token: string, onSelectTask: (taskId: string) => void }) => {
  const { t } = useTranslation();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/notifications`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setNotifications(data);
      }
    } catch (err) {
      console.error('Failed to fetch notifications:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000); // Refresh every 30s
    return () => clearInterval(interval);
  }, [token]);

  const renderAction = (notif: Notification) => {
    const { action, meta, actor } = notif;
    const actorName = actor.firstName || actor.username || t('unknown_user');
    const taskTitle = meta.task_title || t('untitled_task');

    switch (action) {
      case 'created':
        return (
          <>
            <span className="font-normal text-brand-text">{actorName}</span>
            {" "}{t('inbox_created')}{" "}
            <span className="font-normal text-brand-accent italic">"{taskTitle}"</span>
          </>
        );
      case 'status_changed':
        return (
          <>
            <span className="font-normal text-brand-text">{actorName}</span>
            {" "}{t('inbox_moved')}{" "}
            <span className="font-normal text-brand-text">"{taskTitle}"</span>
            {" "}{t('to')}{" "}
            <span className="px-2 py-0.5 bg-brand-accent/10 text-brand-accent rounded-full text-[10px] font-medium uppercase tracking-tighter">
              {meta.new_column_name}
            </span>
          </>
        );
      case 'commented':
        return (
          <>
            <span className="font-normal text-brand-text">{actorName}</span>
            {" "}{t('inbox_commented')}{" "}
            <span className="font-normal text-brand-text">"{taskTitle}"</span>:
            <p className="mt-2 text-xs italic text-brand-muted line-clamp-2">"{meta.comment_body}"</p>
          </>
        );
      case 'assigned':
        return (
          <>
            <span className="font-normal text-brand-text">{actorName}</span>
            {" "}{t('inbox_assigned')}{" "}
            <span className="font-normal text-brand-text">@{meta.assignee_username || meta.assignee_user_id}</span>
            {" "}{t('to')}{" "}
            <span className="font-normal text-brand-text">"{taskTitle}"</span>
          </>
        );
      case 'priority_changed':
        return (
          <>
            <span className="font-normal text-brand-text">{actorName}</span>
            {" "}{t('inbox_priority')}{" "}
            <span className="font-normal text-brand-text">P{meta.new_priority}</span>
            {" "}{t('for')}{" "}
            <span className="font-normal text-brand-text">"{taskTitle}"</span>
          </>
        );
      case 'due_changed':
        return (
          <>
            <span className="font-normal text-brand-text">{actorName}</span>
            {" "}{t('inbox_due')}{" "}
            <span className="font-normal text-brand-text">{new Date(meta.new_due_at).toLocaleDateString()}</span>
            {" "}{t('for')}{" "}
            <span className="font-normal text-brand-text">"{taskTitle}"</span>
          </>
        );
      default:
        return (
          <>
            <span className="font-normal text-brand-text">{actorName}</span>
            {" "}{action}{" "}
            <span className="font-normal text-brand-text">"{taskTitle}"</span>
          </>
        );
    }
  };

  const getIcon = (action: string) => {
    switch (action) {
      case 'created': return <CheckCircle2 className="text-brand-success" size={16} />;
      case 'status_changed': return <ArrowRight className="text-brand-accent" size={16} />;
      case 'commented': return <MessageSquare className="text-brand-accent" size={16} />;
      case 'assigned': return <User className="text-brand-accent" size={16} />;
      case 'priority_changed': return <AlertCircle className="text-brand-danger" size={16} />;
      case 'due_changed': return <Calendar className="text-brand-muted" size={16} />;
      default: return <Inbox className="text-brand-muted" size={16} />;
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 p-4">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="h-24 bg-surface2/50 rounded-2xl animate-pulse" />
        ))}
      </div>
    );
  }

  if (notifications.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-32 text-center opacity-40 px-8">
        <div className="w-20 h-20 bg-surface rounded-3xl shadow-brand-sm flex items-center justify-center text-brand-muted mb-6 border border-brand-border">
          <Inbox size={32} />
        </div>
        <h3 className="text-lg font-medium uppercase tracking-widest mb-2">{t('inbox_empty')}</h3>
        <p className="text-sm font-medium text-brand-muted max-w-xs">{t('inbox_empty_desc')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-32">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted">{t('recent_activity')}</h3>
        <button 
          onClick={fetchNotifications}
          className="p-2 text-brand-accent hover:bg-brand-accent/5 rounded-lg transition-all active:rotate-180"
        >
          <Clock size={14} />
        </button>
      </div>

      <div className="space-y-3">
        {notifications.map((notif) => (
          <div 
            key={notif.id}
            onClick={() => notif.entityType === 'Task' && onSelectTask(notif.entityId)}
            className="group bg-surface border border-brand-border p-5 rounded-2xl shadow-brand-sm hover:border-brand-accent/30 transition-all cursor-pointer active:scale-[0.98]"
          >
            <div className="flex gap-4">
              <div className="w-10 h-10 rounded-full bg-brand-accent/5 border border-brand-border flex items-center justify-center shrink-0">
                {getIcon(notif.action)}
              </div>
              <div className="flex-1 space-y-1">
                <div className="flex justify-between items-center">
                  <span className="text-[9px] font-medium uppercase tracking-widest text-brand-muted/60">{notif.workspace.name}</span>
                  <span className="text-[9px] font-normal text-brand-muted uppercase tracking-widest">
                    {new Date(notif.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <div className="text-sm leading-relaxed text-brand-muted">
                  {renderAction(notif)}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default InboxView;
