import { motion } from 'framer-motion';
import { useEffect, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { showCustomConfirm } from './Dialogs';
import { 
  X, User, CheckCircle2, Trash2, Calendar, AlertCircle, Type, List, 
  Loader2, MessageSquare, Send, CheckSquare, Trash, Plus, Tag, 
  Paperclip, ExternalLink, RefreshCw, ChevronDown, Hash, Mic, Bell
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const pad2 = (n: number) => String(n).padStart(2, '0');

// ISO string -> value for <input type="datetime-local"> in the LOCAL timezone.
function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// ISO string -> value for <input type="date"> in the LOCAL timezone.
// Using toISOString() here shifted the date by a day for users off UTC.
function toLocalDateInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

interface Task {
  id: string;
  title: string;
  columnId: string;
  priority: number;
  dueAt?: string;
  description?: string;
  assigneeUserId?: string;
  assignee?: {
    firstName?: string;
    username?: string;
  };
  author?: {
    id?: string;
    firstName?: string;
    username?: string;
  };
  authorUserId?: string;
  source?: string;
  transcript?: string;
  reminderAt?: string;
  notifyState?: {
    createdNotified?: boolean;
    reminderSent?: boolean;
    overdueNotified?: boolean;
    doneNotified?: boolean;
  };
  labels?: {
    label: {
      id: string;
      name: string;
      color: string;
    }
  }[];
  recurrence?: {
    type: string;
  };
}

interface Props {
  task: Task;
  onClose: () => void;
  onUpdate: (updates: any) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  breakpoint: 'compact' | 'medium' | 'wide';
  columns: { id: string, name: string }[];
  members: { id: string, firstName?: string, username?: string }[];
  labels: { id: string, name: string, color: string }[];
}

import { API_BASE_URL, BASE_URL } from '../shared/config/api';

const TaskDetails = ({ task, onClose, onUpdate, onDelete, breakpoint, columns, members, labels }: Props) => {
  const { t } = useTranslation();

  const translateColumnName = (name: string) => {
    const defaults: Record<string, string> = {
      'Запланировано': 'todo', 'ToDo': 'todo', 'Todo': 'todo',
      'В работе': 'in_progress', 'In Progress': 'in_progress',
      'Завершено': 'done', 'Done': 'done'
    };
    return defaults[name] ? t(defaults[name]) : name;
  };

  const isMobile = breakpoint !== 'wide';
  const [draftColumnId, setDraftColumnId] = useState(task.columnId);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftPriority, setDraftPriority] = useState(task.priority);
  const [draftDescription, setDraftDescription] = useState(task.description || '');
  const [draftDueAt, setDraftDueAt] = useState(toLocalDateInput(task.dueAt));
  const [draftReminderAt, setDraftReminderAt] = useState(toLocalDateTimeInput(task.reminderAt));
  const [draftAssigneeId, setDraftAssigneeId] = useState(task.assigneeUserId || '');
  const [draftRecurrence, setDraftRecurrence] = useState<string>(task.recurrence?.type || 'none');
  const [taskLabels, setTaskLabels] = useState<string[]>(task.labels?.map(l => l.label.id) || []);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'details' | 'comments' | 'history'>('details');
  const [timeline, setTimeline] = useState<any[]>([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [comments, setComments] = useState<any[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [subtasks, setSubtasks] = useState<any[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [attachments, setAttachments] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  
  const dateInputRef = useRef<any>(null);
  const reminderInputRef = useRef<any>(null);
  const assigneeSelectRef = useRef<any>(null);

  useEffect(() => {
    if (task.id) {
      fetchSubtasks();
      fetchAttachments();
    }
  }, [task.id]);

  const fetchAttachments = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/tasks/${task.id}/attachments`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) setAttachments(await response.json());
    } catch (err) { console.error(err); }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    try {
      setUploading(true);
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/tasks/${task.id}/attachments`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      if (response.ok) fetchAttachments();
    } catch (err) { console.error(err); }
    finally { setUploading(false); }
  };

  const handleDeleteAttachment = async (id: string) => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/attachments/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) setAttachments(prev => prev.filter(a => a.id !== id));
    } catch (err) { console.error(err); }
  };

  const fetchSubtasks = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/tasks/${task.id}/subtasks`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) setSubtasks(await response.json());
    } catch (err) { console.error(err); }
  };

  const handleAddSubtask = async () => {
    if (!newSubtaskTitle.trim() || addingSubtask) return;
    try {
      setAddingSubtask(true);
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/tasks/${task.id}/subtasks`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ title: newSubtaskTitle, position: subtasks.length })
      });
      if (response.ok) {
        const subtask = await response.json();
        setSubtasks([...subtasks, subtask]);
        setNewSubtaskTitle('');
      }
    } catch (err) { console.error(err); }
    finally { setAddingSubtask(false); }
  };

  const handleToggleSubtask = async (id: string, isDone: boolean) => {
    setSubtasks(prev => prev.map(s => s.id === id ? { ...s, isDone } : s));
    try {
      const token = localStorage.getItem('token');
      await fetch(`${API_BASE_URL}/subtasks/${id}`, {
        method: 'PATCH',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ isDone })
      });
    } catch (err) { console.error(err); fetchSubtasks(); }
  };

  const handleDeleteSubtask = async (id: string) => {
    setSubtasks(prev => prev.filter(s => s.id !== id));
    try {
      const token = localStorage.getItem('token');
      await fetch(`${API_BASE_URL}/subtasks/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
    } catch (err) { console.error(err); fetchSubtasks(); }
  };

  useEffect(() => {
    if (activeTab === 'history' && timeline.length === 0) fetchTimeline();
    if (activeTab === 'comments' && comments.length === 0) fetchComments();
  }, [activeTab]);

  const fetchComments = async () => {
    setLoadingComments(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/tasks/${task.id}/comments`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) setComments(await response.json());
    } catch (err) { console.error(err); }
    finally { setLoadingComments(false); }
  };

  const handleAddComment = async () => {
    if (!newComment.trim()) return;
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/tasks/${task.id}/comments`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ body: newComment })
      });
      if (response.ok) {
        const comment = await response.json();
        setComments([comment, ...comments]);
        setNewComment('');
      }
    } catch (err) { console.error(err); }
  };

  const fetchTimeline = async () => {
    setLoadingTimeline(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/tasks/${task.id}/timeline`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) setTimeline(await response.json());
    } catch (err) { console.error(err); }
    finally { setLoadingTimeline(false); }
  };

  useEffect(() => {
    const originalStyle = window.getComputedStyle(document.body).overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalStyle;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleStatusChange = (columnId: string) => {
    setDraftColumnId(columnId);
    if (window.Telegram?.WebApp?.HapticFeedback) {
      window.Telegram.WebApp.HapticFeedback.selectionChanged();
    }
  };
  const handlePriorityChange = (priority: number) => {
    setDraftPriority(priority);
    if (window.Telegram?.WebApp?.HapticFeedback) {
      window.Telegram.WebApp.HapticFeedback.selectionChanged();
    }
  };

  useEffect(() => {
    setDraftColumnId(task.columnId);
    setDraftTitle(task.title);
    setIsEditingTitle(false);
    setDraftPriority(task.priority);
    setDraftDescription(task.description || '');
    setDraftDueAt(toLocalDateInput(task.dueAt));
    setDraftReminderAt(toLocalDateTimeInput(task.reminderAt));
    setDraftAssigneeId(task.assigneeUserId || '');
    setDraftRecurrence(task.recurrence?.type || 'none');
    setTaskLabels(task.labels?.map(l => l.label.id) || []);
  }, [task.id, task.columnId, task.priority, task.description, task.dueAt, task.reminderAt, task.assigneeUserId, task.labels, task.recurrence]);

  const handleDone = async (extraUpdates: Record<string, unknown> = {}) => {
    const updates: Record<string, unknown> = { ...extraUpdates };
    if (!('columnId' in updates) && draftColumnId !== task.columnId) updates.columnId = draftColumnId;
    if (draftTitle !== task.title && draftTitle.trim()) updates.title = draftTitle;
    if (draftPriority !== task.priority) updates.priority = draftPriority;
    if (draftDescription !== (task.description || '')) updates.description = draftDescription;
    if (draftDueAt !== toLocalDateInput(task.dueAt)) {
      if (!draftDueAt) {
        updates.dueAt = null;
      } else {
        // Parse the picked YYYY-MM-DD as a LOCAL date, preserving the existing
        // time-of-day (so a dated task keeps its hour instead of jumping to
        // UTC midnight, which shifted the day for users off UTC).
        const [y, m, d] = draftDueAt.split('-').map(Number);
        const prev = task.dueAt ? new Date(task.dueAt) : null;
        const local = new Date(y, m - 1, d, prev ? prev.getHours() : 0, prev ? prev.getMinutes() : 0, 0, 0);
        updates.dueAt = local.toISOString();
      }
    }
    if (draftReminderAt !== toLocalDateTimeInput(task.reminderAt)) {
      updates.reminderAt = draftReminderAt ? new Date(draftReminderAt).toISOString() : null;
    }
    if (draftAssigneeId !== (task.assigneeUserId || '')) updates.assigneeUserId = draftAssigneeId || null;
    if (draftRecurrence !== (task.recurrence?.type || 'none')) {
      updates.recurrence = draftRecurrence === 'none' ? null : { type: draftRecurrence };
    }

    const currentLabelIds = task.labels?.map(l => l.label.id) || [];
    const labelsToAdd = taskLabels.filter(id => !currentLabelIds.includes(id));
    const labelsToRemove = currentLabelIds.filter(id => !taskLabels.includes(id));

    try {
      setSaving(true);
      if (Object.keys(updates).length > 0) await onUpdate(updates);
      const token = localStorage.getItem('token');
      const labelPromises = [
        ...labelsToAdd.map(labelId => fetch(`${API_BASE_URL}/tasks/${task.id}/labels`, {
          method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ labelId })
        })),
        ...labelsToRemove.map(labelId => fetch(`${API_BASE_URL}/tasks/${task.id}/labels/${labelId}`, {
          method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` }
        }))
      ];
      if (labelPromises.length > 0) await Promise.all(labelPromises);
      onClose();
    } finally { setSaving(false); }
  };

  // "Выполнено": save any pending edits AND move the task to the done column.
  const doneColumn = (columns as any[]).find((c: any) => c.isDone)
    || (columns as any[]).find((c: any) => /заверш|done|готов/i.test(c.name));
  const isTaskDone = Boolean((columns as any[]).find((c: any) => c.id === task.columnId)?.isDone);

  const handleComplete = async () => {
    if (window.Telegram?.WebApp?.HapticFeedback) {
      window.Telegram.WebApp.HapticFeedback.notificationOccurred('success');
    }
    await handleDone(doneColumn ? { columnId: doneColumn.id } : {});
  };

  const handleDelete = async () => {
    if (onDelete && await showCustomConfirm(t('confirm_delete_task'))) {
      await onDelete(task.id);
    }
  };

  const PriorityButton = ({ p, current }: { p: number, current: number }) => {
    const configs: any = {
      1: { color: 'bg-red-500', label: t('critical') },
      2: { color: 'bg-orange-500', label: t('high') },
      3: { color: 'bg-amber-500', label: t('medium') },
      4: { color: 'bg-emerald-500', label: t('low') },
    };
    const config = configs[p];
    const isActive = current === p;
    return (
      <button 
        onClick={() => handlePriorityChange(p)}
        className={cn(
          "flex-1 py-3.5 px-2 rounded-2xl border-2 transition-all flex flex-col items-center gap-1.5 shadow-sm",
          isActive 
            ? `${config.color} text-white border-transparent shadow-brand-md ring-4 ring-offset-0 ring-current/10 scale-[1.02]` 
            : "bg-surface2/50 border-brand-border/50 text-brand-muted hover:border-brand-accent/30 hover:bg-surface2"
        )}
      >
        <span className="text-[11px] font-medium uppercase tracking-tighter">P{p}</span>
        <span className="text-[8px] font-medium uppercase truncate w-full text-center tracking-widest">{config.label}</span>
      </button>
    );
  };

  const content = (
    <div 
      className={cn(
        "bg-surface flex flex-col relative overflow-hidden",
        isMobile ? "rounded-t-[40px] h-[94dvh] w-full" : "rounded-[32px] w-[520px] max-w-[calc(100vw-2rem)] h-full max-h-[850px] shadow-brand-2xl border border-brand-border/30"
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <div 
        className="flex-1 overflow-y-auto scroll-smooth custom-scrollbar overscroll-contain"
      >
        {/* Header Section */}
        <div className="px-6 py-8 sm:px-10 sm:pt-12 sm:pb-8 bg-gradient-to-b from-brand-accent/[0.03] to-transparent">
          <div className="flex justify-between items-center mb-8">
            <div className="flex items-center gap-3">
              <div className="p-3.5 bg-brand-accent/10 rounded-[18px] text-brand-accent shadow-brand-sm">
                <Hash size={22} />
              </div>
              <div>
                <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted/60 leading-none">{t('task_card')}</span>
                <p className="text-[11px] font-medium text-brand-accent mt-0.5 uppercase tracking-widest">{task.id.split('-')[0]}</p>
              </div>
            </div>
            <div className="flex gap-2.5">
              <button 
                onClick={handleDelete}
                className="w-11 h-11 rounded-2xl bg-brand-danger/10 flex items-center justify-center text-brand-danger hover:bg-brand-danger hover:text-white transition-all active:scale-90 shadow-brand-sm"
              >
                <Trash2 size={18} />
              </button>
              <button 
                onClick={onClose} 
                className="w-11 h-11 rounded-2xl bg-surface2 border border-brand-border/50 flex items-center justify-center text-brand-muted hover:text-brand-text transition-all active:scale-90 shadow-brand-sm"
              >
                <X size={22} />
              </button>
            </div>
          </div>
          {isEditingTitle ? (
            <textarea
              autoFocus
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={() => setIsEditingTitle(false)}
              className="w-full bg-surface2/40 border-2 border-brand-accent/30 rounded-2xl p-4 text-2xl font-medium leading-tight text-brand-text outline-none resize-none min-h-[100px] uppercase tracking-tight whitespace-pre-wrap"
            />
          ) : (
            <h2 
              onClick={() => setIsEditingTitle(true)}
              className="text-2xl sm:text-3xl font-medium leading-tight text-brand-text tracking-tight uppercase cursor-pointer hover:text-brand-accent transition-colors whitespace-pre-wrap"
            >
              {draftTitle}
            </h2>
          )}

          <div className="flex gap-6 mt-10 border-b border-brand-border/20">
            {[
              { id: 'details', label: t('details'), icon: List },
              { id: 'comments', label: t('comments'), icon: MessageSquare },
              { id: 'history', label: t('history'), icon: RefreshCw }
            ].map(tab => (
              <button 
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={cn(
                  "pb-4 text-[11px] font-medium uppercase tracking-[0.2em] transition-all relative whitespace-nowrap flex items-center gap-2",
                  activeTab === tab.id ? "text-brand-accent" : "text-brand-muted hover:text-brand-text"
                )}
              >
                <tab.icon size={14} className={cn(activeTab === tab.id ? "text-brand-accent" : "text-brand-muted/40")} />
                {tab.label}
                {activeTab === tab.id && (
                  <motion.div layoutId="activeTabIndicator" className="absolute bottom-0 left-0 right-0 h-0.5 bg-brand-accent rounded-full" />
                )}
              </button>
            ))}
          </div>
        </div>

        {activeTab === 'details' ? (
          <div className="px-6 pb-12 sm:px-10 space-y-12">
            {/* Voice / Telegram source */}
            {task.source === 'telegram_voice' && (
              <section className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                <div className="rounded-[28px] border border-brand-accent/20 bg-brand-accent/[0.04] p-6 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <Mic size={14} className="text-brand-accent" />
                    <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-accent">
                      Telegram-бот · голосовое сообщение
                    </span>
                  </div>
                  {task.transcript && (
                    <div>
                      <div className="text-[9px] uppercase tracking-[0.2em] text-brand-muted/70 mb-1.5">Расшифровка</div>
                      <p className="text-sm text-brand-text/90 italic leading-relaxed">«{task.transcript}»</p>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-brand-muted">
                    {task.author && (
                      <span>Автор: {task.author.firstName || (task.author.username ? '@' + task.author.username : '—')}</span>
                    )}
                    {task.authorUserId && <span>TG ID: {task.authorUserId}</span>}
                    {task.reminderAt && (
                      <span className="inline-flex items-center gap-1">
                        <Bell size={12} /> {new Date(task.reminderAt).toLocaleString('ru-RU')}
                      </span>
                    )}
                    {task.notifyState?.createdNotified && (
                      <span className="text-emerald-500">Уведомление отправлено</span>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Status Section */}
            <section className="animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="flex items-center gap-2.5 mb-5">
                <List size={14} className="text-brand-accent" />
                <label className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('current_status')}</label>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {columns.map(col => {
                  const isActive = draftColumnId === col.id;
                  return (
                    <button 
                      key={col.id}
                      onClick={() => handleStatusChange(col.id)}
                      className={cn(
                        "px-4 sm:px-6 py-3 sm:py-3.5 rounded-2xl border-2 font-normal text-xs transition-all flex items-center gap-2.5 shadow-brand-sm",
                        isActive 
                          ? "bg-brand-accent border-transparent text-white ring-4 ring-brand-accent/10" 
                          : "bg-surface border-brand-border/50 text-brand-muted hover:border-brand-accent/30 hover:bg-surface2"
                      )}
                    >
                      {isActive && <CheckCircle2 size={15} />}
                      {translateColumnName(col.name)}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Priority Section */}
            <section className="animate-in fade-in slide-in-from-bottom-4 duration-500 delay-100">
              <div className="flex items-center gap-2.5 mb-5">
                <AlertCircle size={14} className="text-brand-accent" />
                <label className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('priority_level')}</label>
              </div>
              <div className="flex gap-2 sm:gap-3.5">
                {[1, 2, 3, 4].map(p => (
                  <PriorityButton key={p} p={p} current={draftPriority} />
                ))}
              </div>
            </section>

            {/* Labels Section */}
            <section className="animate-in fade-in slide-in-from-bottom-4 duration-500 delay-150">
              <div className="flex items-center gap-2.5 mb-5">
                <Tag size={14} className="text-brand-accent" />
                <label className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('labels')}</label>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {labels.map(label => {
                  const isSelected = taskLabels.includes(label.id);
                  return (
                    <button
                      key={label.id}
                      onClick={() => isSelected ? setTaskLabels(p => p.filter(id => id !== label.id)) : setTaskLabels(p => [...p, label.id])}
                      style={{ 
                        backgroundColor: isSelected ? label.color : `${label.color}08`,
                        color: isSelected ? 'white' : label.color,
                        borderColor: isSelected ? 'transparent' : `${label.color}25`
                      }}
                      className={cn(
                        "px-5 py-2.5 rounded-2xl border font-normal text-[10px] uppercase tracking-wider transition-all active:scale-95 shadow-sm",
                        isSelected ? "shadow-brand-md ring-4 ring-offset-0 ring-current/10" : "hover:bg-surface2 hover:border-brand-accent/30"
                      )}
                    >
                      {label.name}
                    </button>
                  );
                })}
                {labels.length === 0 && (
                  <p className="text-[10px] font-normal text-brand-muted/60 uppercase tracking-[0.15em] py-4 px-1 border-2 border-dashed border-brand-border/30 rounded-[20px] w-full text-center">
                    {t('no_labels_workspace')}
                  </p>
                )}
              </div>
            </section>

            {/* Config Grid */}
            <section className="grid grid-cols-1 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-200">
              {/* Assignee Card */}
              <div className="bg-surface2/40 border border-brand-border/50 rounded-[28px] p-6 space-y-5 hover:border-brand-accent/20 transition-all shadow-brand-sm">
                <div className="flex items-center gap-2.5">
                  <User size={14} className="text-brand-accent" />
                  <span className="text-[9px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('assignee')}</span>
                </div>
                <div className="relative w-full cursor-pointer group" onClick={() => (assigneeSelectRef.current as any)?.showPicker?.() || assigneeSelectRef.current?.focus()}>
                  <select 
                    ref={assigneeSelectRef} value={draftAssigneeId} onChange={e => setDraftAssigneeId(e.target.value)}
                    className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10 appearance-none"
                  >
                    <option value="">{t('unassigned')}</option>
                    {members.map(m => <option key={m.id} value={m.id}>{m.firstName || m.username || m.id}</option>)}
                  </select>
                  <div className="w-full bg-surface border border-brand-border/60 rounded-[20px] px-5 py-4 font-normal text-sm text-brand-text flex items-center justify-between transition-all group-hover:border-brand-accent/40 shadow-sm active:scale-[0.98]">
                    <div className="flex items-center gap-3 truncate">
                      <div className="w-8 h-8 rounded-full bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center text-brand-accent text-[11px] font-medium">
                        {draftAssigneeId ? (members.find(m => m.id === draftAssigneeId)?.firstName?.[0] || '?') : <User size={14} />}
                      </div>
                      <span className="truncate">
                        {draftAssigneeId ? (members.find(m => m.id === draftAssigneeId)?.firstName || members.find(m => m.id === draftAssigneeId)?.username || draftAssigneeId) : t('unassigned')}
                      </span>
                    </div>
                    <ChevronDown size={16} className="text-brand-muted/40 group-hover:text-brand-accent" />
                  </div>
                </div>
              </div>

              {/* Due Date Card */}
              <div className="bg-surface2/40 border border-brand-border/50 rounded-[28px] p-6 space-y-5 hover:border-brand-accent/20 transition-all shadow-brand-sm">
                <div className="flex items-center gap-2.5">
                  <Calendar size={14} className="text-brand-accent" />
                  <span className="text-[9px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('due_date')}</span>
                </div>
                <div className="relative w-full cursor-pointer group" onClick={() => (dateInputRef.current as any)?.showPicker?.() || dateInputRef.current?.focus()}>
                  <input ref={dateInputRef} type="date" value={draftDueAt} onChange={e => setDraftDueAt(e.target.value)} className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10" />
                  <div className="w-full bg-surface border border-brand-border/60 rounded-[20px] px-5 py-4 font-normal text-sm text-brand-text flex items-center justify-between transition-all group-hover:border-brand-accent/40 shadow-sm active:scale-[0.98]">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center text-brand-accent shadow-sm">
                        <Calendar size={14} />
                      </div>
                      <span className={cn(!draftDueAt && "text-brand-muted/50")}>
                        {draftDueAt ? new Date(draftDueAt).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }) : t('choose')}
                      </span>
                    </div>
                    <ChevronDown size={16} className="text-brand-muted/40 group-hover:text-brand-accent" />
                  </div>
                </div>
              </div>

              {/* Reminder (explicit, e.g. dictated by voice) */}
              <div className="bg-surface2/40 border border-brand-border/50 rounded-[28px] p-6 space-y-5 hover:border-brand-accent/20 transition-all shadow-brand-sm">
                <div className="flex items-center gap-2.5">
                  <Bell size={14} className="text-brand-accent" />
                  <span className="text-[9px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('reminder', 'Напоминание')}</span>
                </div>
                <div className="relative w-full cursor-pointer group" onClick={() => (reminderInputRef.current as any)?.showPicker?.() || reminderInputRef.current?.focus()}>
                  <input ref={reminderInputRef} type="datetime-local" value={draftReminderAt} onChange={e => setDraftReminderAt(e.target.value)} className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10" />
                  <div className="w-full bg-surface border border-brand-border/60 rounded-[20px] px-5 py-4 font-normal text-sm text-brand-text flex items-center justify-between transition-all group-hover:border-brand-accent/40 shadow-sm active:scale-[0.98]">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center text-brand-accent shadow-sm">
                        <Bell size={14} />
                      </div>
                      <span className={cn(!draftReminderAt && "text-brand-muted/50")}>
                        {draftReminderAt ? new Date(draftReminderAt).toLocaleString([], { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('choose')}
                      </span>
                    </div>
                    {draftReminderAt ? (
                      <button onClick={(e) => { e.stopPropagation(); setDraftReminderAt(''); }} className="relative z-20 text-brand-muted/40 hover:text-brand-danger transition-colors"><X size={16} /></button>
                    ) : (
                      <ChevronDown size={16} className="text-brand-muted/40 group-hover:text-brand-accent" />
                    )}
                  </div>
                </div>
              </div>

              {/* Recurrence Card */}
              <div className="bg-surface2/40 border border-brand-border/50 rounded-[28px] p-6 space-y-5 hover:border-brand-accent/20 transition-all shadow-brand-sm">
                <div className="flex items-center gap-2.5">
                  <RefreshCw size={14} className="text-brand-accent" />
                  <span className="text-[9px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('recurrence')}</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {['none', 'daily', 'weekly', 'monthly'].map(r => (
                    <button
                      key={r} onClick={() => setDraftRecurrence(r)}
                      className={cn(
                        "px-4 py-3.5 rounded-xl border font-normal text-[10px] uppercase tracking-widest transition-all active:scale-95 shadow-sm",
                        draftRecurrence === r 
                          ? "bg-brand-accent text-white border-transparent shadow-brand-md ring-4 ring-brand-accent/10" 
                          : "bg-surface text-brand-muted border-brand-border/60 hover:bg-surface2 hover:border-brand-accent/30"
                      )}
                    >
                      {t(`recurrence_${r}`)}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Description Block */}
            <section className="animate-in fade-in slide-in-from-bottom-4 duration-500 delay-250">
              <div className="flex items-center gap-2.5 mb-5">
                <Type size={14} className="text-brand-accent" />
                <label className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('description')}</label>
              </div>
              <textarea 
                value={draftDescription} onChange={e => setDraftDescription(e.target.value)}
                placeholder={t('no_description')}
                className="w-full bg-surface2/20 rounded-[28px] p-8 border-2 border-dashed border-brand-border/50 min-h-[220px] text-[15px] text-brand-text leading-relaxed outline-none focus:border-brand-accent/30 focus:bg-surface2/40 transition-all resize-none shadow-inner"
              />
            </section>

            {/* Attachments Section */}
            <section className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-300">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Paperclip size={14} className="text-brand-accent" />
                  <label className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('attachments')}</label>
                </div>
                <label className="cursor-pointer">
                  <input type="file" className="hidden" onChange={handleFileUpload} disabled={uploading} />
                  <div className="flex items-center gap-2 px-5 py-2.5 bg-brand-accent/10 text-brand-accent rounded-2xl text-[10px] font-medium uppercase tracking-widest hover:bg-brand-accent/20 transition-all active:scale-95 shadow-brand-sm">
                    {uploading ? <Loader2 size={12} className="animate-spin" /> : <Plus size={14} />}
                    {t('add_attachment')}
                  </div>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {attachments.map(att => (
                  <div key={att.id} className="group relative bg-surface border border-brand-border/60 rounded-[20px] p-4 flex items-center gap-4 hover:border-brand-accent/40 transition-all overflow-hidden shadow-brand-sm">
                    <div className="w-12 h-12 rounded-[14px] bg-surface2 flex items-center justify-center shrink-0 border border-brand-border/50 overflow-hidden shadow-inner">
                      {att.fileType?.startsWith('image/') 
                        ? <img src={`${BASE_URL}${att.url}`} alt={att.name} className="w-full h-full object-cover" />
                        : <Paperclip size={20} className="text-brand-muted/60" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-normal text-brand-text truncate">{att.name}</p>
                      <p className="text-[9px] text-brand-muted/60 uppercase tracking-widest font-medium mt-1.5">{att.fileSize ? `${(att.fileSize / 1024).toFixed(1)} KB` : ''}</p>
                    </div>
                    <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all sm:translate-x-2 sm:group-hover:translate-x-0">
                      <a href={`${BASE_URL}${att.url}`} target="_blank" rel="noopener noreferrer" className="w-10 h-10 rounded-xl bg-surface2 flex items-center justify-center text-brand-muted hover:text-brand-accent transition-all"><ExternalLink size={16} /></a>
                      <button onClick={() => handleDeleteAttachment(att.id)} className="w-10 h-10 rounded-xl bg-surface2 flex items-center justify-center text-brand-muted hover:text-brand-danger transition-all"><Trash2 size={16} /></button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Checklist Section */}
            <section className="animate-in fade-in slide-in-from-bottom-4 duration-500 delay-350">
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-2.5">
                  <CheckSquare size={14} className="text-brand-accent" />
                  <label className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('subtasks')}</label>
                </div>
                {subtasks.length > 0 && <div className="px-3 py-1 bg-brand-accent/5 border border-brand-accent/10 rounded-lg"><span className="text-[10px] font-medium text-brand-accent uppercase tracking-widest">{subtasks.filter(s => s.isDone).length} / {subtasks.length}</span></div>}
              </div>
              {subtasks.length > 0 && (
                <div className="w-full h-2 bg-surface2 rounded-full mb-8 overflow-hidden shadow-inner border border-brand-border/30">
                  <motion.div className="h-full bg-gradient-to-r from-brand-accent to-brand-success" initial={{ width: 0 }} animate={{ width: `${(subtasks.filter(s => s.isDone).length / subtasks.length) * 100}%` }} transition={{ type: "spring", stiffness: 50, damping: 20 }} />
                </div>
              )}
              <div className="space-y-4">
                {subtasks.map((st) => (
                  <div key={st.id} className="flex items-center gap-4 group bg-surface2/[0.15] hover:bg-surface2/30 p-4 rounded-[20px] transition-all border border-transparent hover:border-brand-border/40">
                    <button onClick={() => handleToggleSubtask(st.id, !st.isDone)} className={cn("w-6 h-6 rounded-[10px] flex items-center justify-center transition-all shadow-sm shrink-0", st.isDone ? "bg-brand-success text-white ring-4 ring-brand-success/10" : "bg-surface border-2 border-brand-border text-transparent hover:border-brand-accent")}>
                      <CheckCircle2 size={14} strokeWidth={3} />
                    </button>
                    <span className={cn("flex-1 text-[14px] font-normal transition-all", st.isDone ? "text-brand-muted/50 line-through" : "text-brand-text")}>{st.title}</span>
                    <button onClick={() => handleDeleteSubtask(st.id)} className="w-10 h-10 rounded-xl flex items-center justify-center text-brand-muted opacity-0 group-hover:opacity-100 hover:text-brand-danger hover:bg-brand-danger/10 transition-all"><Trash size={16} /></button>
                  </div>
                ))}
                <div className="relative mt-6 group">
                  <input value={newSubtaskTitle} onChange={e => setNewSubtaskTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAddSubtask()} placeholder={t('subtask_placeholder')} className="w-full bg-surface border-2 border-brand-border/50 group-hover:border-brand-accent/30 focus:border-brand-accent rounded-[22px] px-6 pr-14 py-4.5 text-sm text-brand-text outline-none transition-all shadow-brand-sm" />
                  <button onClick={handleAddSubtask} disabled={!newSubtaskTitle.trim() || addingSubtask} className="absolute right-2.5 top-1/2 -translate-y-1/2 w-12 h-12 bg-brand-accent text-white rounded-[16px] flex items-center justify-center shadow-brand active:scale-90 transition-all z-20">
                    {addingSubtask ? <Loader2 size={18} className="animate-spin" /> : <Plus size={26} />}
                  </button>
                </div>
              </div>
            </section>
          </div>
        ) : activeTab === 'comments' ? (
          <div className="px-6 pb-12 sm:px-10 flex flex-col h-full min-h-[400px]">
            <div className="mb-10 pt-6">
              <div className="relative group">
                <textarea 
                  value={newComment} onChange={e => setNewComment(e.target.value)} placeholder={t('type_comment_placeholder')}
                  className="w-full bg-surface border-2 border-brand-border/50 group-hover:border-brand-accent/30 focus:border-brand-accent rounded-[24px] p-6 pr-16 text-sm text-brand-text outline-none transition-all resize-none min-h-[120px] shadow-brand-sm"
                />
                <button onClick={handleAddComment} disabled={!newComment.trim()} className="absolute bottom-4 right-4 w-12 h-12 bg-brand-accent text-white rounded-[16px] flex items-center justify-center shadow-brand active:scale-90 transition-all disabled:opacity-50"><Send size={20} /></button>
              </div>
            </div>
            <div className="space-y-8 flex-1">
              {loadingComments ? (
                <div className="py-12 flex justify-center"><Loader2 className="animate-spin text-brand-accent" /></div>
              ) : comments.length === 0 ? (
                <div className="py-20 text-center opacity-30 flex flex-col items-center">
                  <div className="w-20 h-20 bg-surface2 rounded-full flex items-center justify-center mb-6 shadow-inner"><MessageSquare size={40} className="text-brand-muted" /></div>
                  <p className="uppercase font-medium text-[10px] tracking-[0.2em]">{t('no_comments_yet')}</p>
                </div>
              ) : (
                <div className="space-y-8">
                  {comments.map((c) => (
                    <div key={c.id} className="flex gap-5 group animate-in fade-in slide-in-from-left-4 duration-500">
                      <div className="w-11 h-11 rounded-[14px] bg-brand-accent/5 border border-brand-accent/10 flex items-center justify-center text-brand-accent font-medium text-xs shrink-0 shadow-sm transition-transform group-hover:scale-110">
                        {(c.author?.firstName || c.author?.username || '?').charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 space-y-2">
                        <div className="flex justify-between items-center px-1">
                          <span className="text-[11px] font-medium text-brand-text uppercase tracking-widest">{c.author?.firstName || c.author?.username || t('unknown_user')}</span>
                          <span className="text-[9px] font-normal text-brand-muted/60 uppercase tracking-widest">{new Date(c.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <div className="bg-surface2/40 border border-brand-border/50 rounded-[24px] rounded-tl-none p-5 shadow-brand-sm group-hover:border-brand-accent/20 transition-all">
                          <p className="text-[14px] text-brand-text leading-relaxed whitespace-pre-wrap">{c.body}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="px-6 pb-12 sm:px-10 space-y-8">
            {loadingTimeline ? (
              <div className="py-12 flex justify-center"><Loader2 className="animate-spin text-brand-accent" /></div>
            ) : timeline.length === 0 ? (
              <div className="py-20 text-center opacity-30 flex flex-col items-center">
                <div className="w-20 h-20 bg-surface2 rounded-full flex items-center justify-center mb-6 shadow-inner"><RefreshCw size={40} className="text-brand-muted" /></div>
                <p className="uppercase font-medium text-[10px] tracking-[0.2em]">{t('history_empty')}</p>
              </div>
            ) : (
              <div className="space-y-6 pt-6">
                {timeline.map((log) => (
                  <div key={log.id} className="flex gap-5 animate-in fade-in slide-in-from-left-4 duration-500">
                    <div className="flex flex-col items-center shrink-0">
                      <div className="w-9 h-9 rounded-[12px] bg-brand-accent/5 border border-brand-accent/10 flex items-center justify-center text-[10px] font-medium text-brand-accent uppercase shadow-sm">
                        {log.actor?.firstName?.charAt(0) || '?'}
                      </div>
                      <div className="w-0.5 flex-1 bg-brand-border/10 my-2" />
                    </div>
                    <div className="pb-6 flex-1">
                      <div className="flex justify-between items-start mb-2 px-1">
                        <span className="text-[11px] font-medium text-brand-text uppercase tracking-widest">{log.actor?.firstName || t('unknown_user')}</span>
                        <span className="text-[9px] font-normal text-brand-muted/60 uppercase tracking-widest">{new Date(log.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <div className="bg-surface2/30 border border-brand-border/40 rounded-2xl p-4 shadow-inner">
                        <p className="text-[13px] text-brand-muted leading-relaxed font-medium">
                          {log.action === 'status_changed' ? <>{t('moved_to')} <span className="text-brand-text font-medium uppercase">"{translateColumnName(log.meta?.new_column_name)}"</span></>
                          : log.action === 'assigned' ? <>{t('assigned_to')} <span className="text-brand-text font-medium uppercase">@{log.meta?.assignee_username}</span></>
                          : log.action === 'due_changed' ? <>{t('changed_due')} <span className="text-brand-text font-medium uppercase">{new Date(log.meta?.new_due_at).toLocaleDateString()}</span></>
                          : log.action === 'created' ? t('task_created')
                          : log.action === 'priority_changed' ? <>{t('priority_changed_to')} <span className="text-brand-text font-medium uppercase">P{log.meta?.new_priority}</span></>
                          : log.action}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className={cn(
        "px-6 py-6 sm:px-10 sm:py-8 border-t border-brand-border/50 bg-surface shadow-[0_-8px_30px_rgba(0,0,0,0.02)] backdrop-blur-md shrink-0",
        isMobile ? "pb-[calc(env(safe-area-inset-bottom,20px)+24px)]" : "pb-8"
      )}>
        <div className="flex gap-3">
          {!isTaskDone && doneColumn && (
            <button
              onClick={handleComplete} disabled={saving}
              className="flex-[1.4] py-4.5 bg-brand-success text-white rounded-[20px] font-medium uppercase tracking-[0.15em] shadow-brand-xl active:scale-[0.98] transition-all flex items-center justify-center gap-2.5 disabled:opacity-70 text-sm"
            >
              {saving ? <Loader2 size={20} className="animate-spin" /> : <CheckCircle2 size={20} />}
              {t('mark_done')}
            </button>
          )}
          <button
            onClick={() => handleDone()} disabled={saving}
            className={cn(
              "py-4.5 rounded-[20px] font-medium uppercase tracking-[0.15em] shadow-brand-xl active:scale-[0.98] transition-all flex items-center justify-center gap-2.5 disabled:opacity-70 text-sm",
              !isTaskDone && doneColumn ? "flex-1 bg-brand-accent text-white" : "w-full bg-brand-accent text-white"
            )}
          >
            {saving ? <Loader2 size={20} className="animate-spin" /> : <RefreshCw size={18} />}
            {t('save')}
          </button>
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <motion.div 
        initial={{ opacity: 0 }} 
        animate={{ opacity: 1 }} 
        exit={{ opacity: 0 }} 
        className="fixed inset-0 z-[100] flex items-end justify-center bg-brand-text/60 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div 
          className="relative w-full" 
          layoutId={`task-${task.id}`}
          initial={{ y: "100%" }} 
          animate={{ y: 0 }} 
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 32, stiffness: 300 }}
        >
          {content}
        </motion.div>
      </motion.div>
    );
  }

  return (
    <motion.div 
      initial={{ opacity: 0 }} 
      animate={{ opacity: 1 }} 
      exit={{ opacity: 0 }} 
      className="fixed inset-0 z-[100] flex items-center justify-end p-4 sm:p-8 bg-brand-text/10 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <motion.div
        initial={{ x: 100 }}
        animate={{ x: 0 }}
        exit={{ x: 100 }}
        className="relative h-full"
      >
        {content}
      </motion.div>
    </motion.div>
  );
};

export default TaskDetails;
