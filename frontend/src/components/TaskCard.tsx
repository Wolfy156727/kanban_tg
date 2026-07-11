import { memo } from 'react';
import { motion } from 'framer-motion';
import { Clock, CheckCircle2, Circle, User as UserIcon, Check, AlertCircle, Calendar } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// On touch devices HTML5 drag doesn't work and `draggable` + touch-action:none
// only break scrolling that starts on a card — keep dragging for pointers.
const isTouchDevice = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

const PriorityBadge = ({ priority, t }: { priority: number, t: any }) => {
  const configs: any = {
    1: { color: 'text-red-500', bg: 'bg-red-500/10', icon: AlertCircle, label: t('critical') },
    2: { color: 'text-orange-500', bg: 'bg-orange-500/10', icon: Clock, label: t('high') },
    3: { color: 'text-amber-500', bg: 'bg-amber-500/10', icon: Calendar, label: t('medium') },
    4: { color: 'text-emerald-500', bg: 'bg-emerald-500/10', icon: Circle, label: t('low') },
  };
  const config = configs[priority] || configs[4];
  const Icon = config.icon;
  return (
    <div className={cn("flex items-center gap-1.5 px-2.5 py-1 rounded-lg", config.bg, config.color, "border border-current/10 shadow-sm")}>
      <Icon size={10} strokeWidth={3} />
      <span className="text-[9px] font-medium uppercase tracking-widest">{config.label}</span>
    </div>
  );
};

export const TaskCard = memo(({ 
  task, 
  isDone, 
  isSelected, 
  isBulkMode, 
  onSelectTask, 
  setSelectedTaskIds, 
  onDragStart, 
  onDragEnd, 
  setIsBulkMode, 
  t 
}: any) => {
  const handleTaskClick = () => {
    if (isBulkMode) {
      setSelectedTaskIds((prev: string[]) => 
        prev.includes(task.id) ? prev.filter(id => id !== task.id) : [...prev, task.id]
      );
      if (window.Telegram?.WebApp?.HapticFeedback) {
        window.Telegram.WebApp.HapticFeedback.selectionChanged();
      }
    } else {
      onSelectTask(task);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      draggable={!isBulkMode && !isTouchDevice}
      onDragStart={(e: any) => onDragStart(e, task.id)} 
      onDragEnd={(e: any) => onDragEnd(e)} 
      onClick={handleTaskClick}
      onContextMenu={(e) => {
        e.preventDefault();
        setIsBulkMode(true);
        setSelectedTaskIds([task.id]);
        if (window.Telegram?.WebApp?.HapticFeedback) {
          window.Telegram.WebApp.HapticFeedback.impactOccurred('medium');
        }
      }}
      className={cn(
        "bg-surface p-5 rounded-[22px] border shadow-brand-sm active:scale-[0.98] transition-all cursor-pointer group relative flex flex-col gap-4 mb-4 select-none overflow-hidden",
        !isTouchDevice && "touch-none",
        isSelected ? "border-brand-accent ring-2 ring-brand-accent/20" : "border-brand-border/60 hover:border-brand-accent/40"
      )}
    >
      {isBulkMode && (
        <div className={cn(
          "absolute top-3 right-3 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all z-20",
          isSelected ? "bg-brand-accent border-transparent text-white" : "bg-surface/80 border-brand-border"
        )}>
          {isSelected && <Check size={14} strokeWidth={4} />}
        </div>
      )}

      <div className="absolute inset-0 bg-gradient-to-br from-brand-accent/[0.02] to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
      
      <div className="flex justify-between items-start gap-4 relative z-10">
        <div className="flex-1 space-y-2.5">
          {task.labels && task.labels.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {task.labels.map((l: any) => (
                <div key={l.label.id} className="px-2.5 py-0.5 rounded-full text-[8px] font-medium uppercase tracking-[0.15em] text-white shadow-sm ring-2 ring-white/10" style={{ backgroundColor: l.label.color }}>{l.label.name}</div>
              ))}
            </div>
          )}
          <h4 className="text-[14px] font-medium text-brand-text leading-[1.4] group-hover:text-brand-accent transition-colors tracking-tight whitespace-pre-wrap">{task.title}</h4>
        </div>
        <div className={cn("w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all", isDone ? "text-brand-success bg-brand-success/10" : "text-brand-muted/40 bg-surface2")}>
          {isDone ? <CheckCircle2 size={18} strokeWidth={2.5} /> : <Circle size={18} strokeWidth={2} />}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-auto relative z-10 border-t border-brand-border/30 pt-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-brand-accent/5 border border-brand-border/60 flex items-center justify-center text-brand-accent text-[11px] font-medium uppercase overflow-hidden shadow-inner">
            {task.assignee?.firstName?.charAt(0) || <UserIcon size={14} className="opacity-40" />}
          </div>
          {task.dueAt && (
            <div className="flex flex-col">
              <span className="text-[8px] font-medium uppercase tracking-widest text-brand-muted/50 leading-none mb-1">{t('due_date')}</span>
              <div className="flex items-center gap-1 text-[10px] font-medium text-brand-muted/80 uppercase tracking-wider">
                <Clock size={11} className="opacity-50" />
                <span>{new Date(task.dueAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
              </div>
            </div>
          )}
        </div>
        <PriorityBadge priority={task.priority} t={t} />
      </div>
    </motion.div>
  );
});

TaskCard.displayName = 'TaskCard';
