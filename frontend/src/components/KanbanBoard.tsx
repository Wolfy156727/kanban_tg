import { useState, useEffect, useRef, memo } from 'react';
import { 
  Clock, CheckCircle2, Circle, User as UserIcon, Plus, 
  AlertCircle, Calendar, Pencil, Check, ChevronLeft, 
  ChevronRight, Layout, X, Trash2, ChevronDown
} from 'lucide-react';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { showCustomConfirm, showCustomPrompt, showCustomAlert } from './Dialogs';

import { 
  DndContext, 
  DragOverlay, 
  closestCenter, 
  KeyboardSensor, 
  PointerSensor, 
  useSensor, 
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
  defaultDropAnimationSideEffects
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  horizontalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { restrictToHorizontalAxis } from '@dnd-kit/modifiers';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// On touch devices HTML5 drag doesn't work and `draggable` + touch-action:none
// only break scrolling that starts on a card — keep dragging for pointers.
const isTouchDevice = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

interface Task {
  id: string;
  title: string;
  columnId: string;
  priority: number;
  dueAt?: string;
  assignee?: {
    firstName?: string;
    username?: string;
  };
  labels?: {
    label: {
      id: string;
      name: string;
      color: string;
    }
  }[];
}

interface Column {
  id: string;
  name: string;
  isDone?: boolean;
}

import { API_BASE_URL } from '../shared/config/api';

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

const TaskCard = memo(({ 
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

const SortableColumn = ({
  column,
  breakpoint,
  boardColor,
  editingColumnId,
  tempColumnName,
  setTempColumnName,
  saveColumnName,
  startEditingColumn,
  handleDeleteColumn,
  handleCreateTask,
  tasks,
  onDragOver,
  onDragLeave,
  onDrop,
  translateColumnName,
  t,
  inputRef,
  selectedTaskIds,
  isBulkMode,
  onSelectTask,
  setSelectedTaskIds,
  onDragStart,
  onDragEnd,
  setIsBulkMode
}: any) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: column.id });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div 
      ref={setNodeRef} 
      style={style}
      className={cn(
        "flex flex-col shrink-0 snap-center relative", 
        breakpoint === 'wide' ? "flex-1 min-w-[320px] max-w-[600px] px-0" : "w-full px-4"
      )}
    >
      <div className="flex items-center justify-between px-3 mb-4 sticky top-0 bg-bg/90 backdrop-blur-xl z-10 py-3 border-b border-brand-border/10 rounded-b-[24px] shadow-sm">
        <div className="absolute top-0 left-0 right-0 h-1 rounded-full opacity-80" style={{ backgroundColor: boardColor }} />
        
        {/* Drag Handle */}
        <div 
          {...attributes} 
          {...listeners}
          className="p-2 cursor-grab active:cursor-grabbing text-brand-muted/40 hover:text-brand-accent transition-colors shrink-0 -ml-2"
        >
          <Layout size={16} />
        </div>

        <div className="flex items-center gap-4 flex-1 min-w-0">
          {editingColumnId === column.id ? (
            <div className="flex items-center gap-2 flex-1 animate-in zoom-in-95 duration-200">
              <input 
                ref={inputRef} value={tempColumnName} onChange={(e) => setTempColumnName(e.target.value)}
                onBlur={() => saveColumnName(column.id)} onKeyDown={(e) => e.key === 'Enter' && saveColumnName(column.id)}
                className="bg-surface border-2 border-brand-accent px-4 py-2 rounded-xl text-sm font-medium uppercase tracking-tight text-brand-text w-full outline-none shadow-brand-sm"
              />
              <button onClick={() => saveColumnName(column.id)} className="w-10 h-10 rounded-xl bg-brand-success/10 text-brand-success flex items-center justify-center shrink-0 active:scale-90 transition-all"><Check size={20} strokeWidth={3} /></button>
            </div>
          ) : (
            <div className="flex flex-col min-w-0 flex-1">
              <h3 className="font-medium text-sm uppercase tracking-tight text-brand-text truncate leading-none mb-1.5" title={translateColumnName(column.name)}>{translateColumnName(column.name)}</h3>
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-brand-accent shadow-[0_0_8px_rgba(79,70,229,0.5)]" />
                <span className="text-[10px] font-medium text-brand-muted/60 uppercase tracking-widest">
                  {tasks.filter((t: any) => t.columnId === column.id).length} {t('items')}
                </span>
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0 ml-4">
          {editingColumnId !== column.id && (
            <>
              {tasks.filter((t: any) => t.columnId === column.id).length === 0 && (
                <button onClick={() => handleDeleteColumn(column.id)} className="w-10 h-10 text-brand-muted hover:text-brand-danger transition-all rounded-xl hover:bg-brand-danger/5 flex items-center justify-center active:scale-90"><Trash2 size={16} /></button>
              )}
              <button onClick={() => startEditingColumn(column)} className="w-10 h-10 text-brand-muted hover:text-brand-accent transition-all rounded-xl hover:bg-brand-accent/5 flex items-center justify-center active:scale-90"><Pencil size={16} /></button>
            </>
          )}
          <button onClick={() => handleCreateTask(column.id)} className="w-10 h-10 bg-brand-accent/10 text-brand-accent hover:bg-brand-accent hover:text-white transition-all rounded-xl flex items-center justify-center active:scale-90 shadow-sm"><Plus size={22} /></button>
        </div>
      </div>

      <div 
        onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={(e) => onDrop(e, column.id)}
        className="space-y-4 overflow-y-auto flex-1 px-1 scrollbar-hide pb-20 min-h-[500px] rounded-[28px]"
      >
        <AnimatePresence initial={false}>
          {tasks.filter((t: any) => t.columnId === column.id).map((task: any) => (
            <TaskCard 
              key={task.id} 
              task={task} 
              isDone={!!column.isDone} 
              isSelected={selectedTaskIds.includes(task.id)}
              isBulkMode={isBulkMode}
              onSelectTask={onSelectTask}
              setSelectedTaskIds={setSelectedTaskIds}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              setIsBulkMode={setIsBulkMode}
              t={t}
            />
          ))}
        </AnimatePresence>
        
        {tasks.filter((t: any) => t.columnId === column.id).length === 0 && (
          <div 
            onClick={() => handleCreateTask(column.id)}
            className="h-40 border-2 border-dashed border-brand-border/40 rounded-[28px] flex flex-col items-center justify-center bg-surface2/20 hover:bg-brand-accent/[0.03] hover:border-brand-accent/30 transition-all cursor-pointer mt-4 group"
          >
             <div className="w-14 h-14 rounded-full bg-surface border border-brand-border/50 flex items-center justify-center text-brand-muted/40 mb-4 group-hover:scale-110 group-hover:text-brand-accent/60 transition-all shadow-sm"><Plus size={32} /></div>
             <p className="font-medium text-[10px] uppercase tracking-[0.2em] text-brand-muted/50 group-hover:text-brand-accent/60 transition-colors">{t('add_task')}</p>
          </div>
        )}
      </div>
    </div>
  );
};

const KanbanBoard = memo(({ 
  token, workspaceId, boardId, columns, tasks, boardColor = '#2563EB',
  onTasksChange, onColumnsChange, onSelectTask 
}: { 
  token: string, workspaceId: string | null, boardId: string | null, 
  columns: Column[], tasks: Task[], boardColor?: string,
  onTasksChange: (tasks: Task[]) => void, onColumnsChange: (cols: Column[]) => void, 
  onSelectTask: (task: Task) => void 
}) => {
  const { t } = useTranslation();
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [tempColumnName, setTempColumnName] = useState('');
  const breakpoint = useBreakpoint();
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);

    if (over && active.id !== over.id) {
      const oldIndex = columns.findIndex((col) => col.id === active.id);
      const newIndex = columns.findIndex((col) => col.id === over.id);
      
      const newColumns = arrayMove(columns, oldIndex, newIndex);
      onColumnsChange(newColumns);
      
      // Save order to localStorage
      if (boardId) {
        localStorage.setItem(`column_order_${boardId}`, JSON.stringify(newColumns.map(c => c.id)));
      }
    }
  };

  const checkScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, scrollWidth, offsetWidth } = scrollRef.current;
      // Use 1px threshold and Math.ceil to handle sub-pixel rendering issues
      setCanScrollLeft(scrollLeft > 1);
      setCanScrollRight(Math.ceil(scrollLeft + offsetWidth) < scrollWidth - 1);
      // On mobile each column is exactly one viewport wide (snap), so the
      // active column follows the swipe position.
      if (breakpoint !== 'wide' && offsetWidth > 0) {
        const idx = Math.min(Math.max(Math.round(scrollLeft / offsetWidth), 0), Math.max(columns.length - 1, 0));
        setActiveIdx((prev) => (prev === idx ? prev : idx));
      }
    }
  };

  // Keep the active column tab visible in the tab strip.
  useEffect(() => {
    const el = tabsRef.current?.children[activeIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [activeIdx]);

  useEffect(() => {
    checkScroll();
    const current = scrollRef.current;
    if (current) {
      current.addEventListener('scroll', checkScroll);
      window.addEventListener('resize', checkScroll);
      
      // Use ResizeObserver for more reliable scroll checking
      const resizeObserver = new ResizeObserver(() => {
        checkScroll();
      });
      resizeObserver.observe(current);
      
      return () => {
        current.removeEventListener('scroll', checkScroll);
        window.removeEventListener('resize', checkScroll);
        resizeObserver.disconnect();
      };
    }
  }, [columns, tasks]); // Added tasks to dependencies as it can change column height/layout

  const scrollBoard = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const { offsetWidth } = scrollRef.current;
      // On desktop, move by a bit more than one column width (around 350px)
      // or by 80% of the view for large screens
      const scrollAmount = breakpoint === 'wide' ? Math.max(350, offsetWidth * 0.4) : offsetWidth * 0.8;
      scrollRef.current.scrollBy({ left: direction === 'left' ? -scrollAmount : scrollAmount, behavior: 'smooth' });
      
      // Force check after a short delay for smooth scroll completion
      setTimeout(checkScroll, 500);
    }
  };

  const scrollToIndex = (index: number) => {
    if (scrollRef.current) {
      const container = scrollRef.current;
      const columnWidth = container.offsetWidth;
      container.scrollTo({ left: index * columnWidth, behavior: 'smooth' });
    }
  };

  const translateColumnName = (name: string) => {
    const defaults: Record<string, string> = {
      'Запланировано': 'todo', 'ToDo': 'todo', 'Todo': 'todo',
      'В работе': 'in_progress', 'In Progress': 'in_progress',
      'Завершено': 'done', 'Done': 'done'
    };
    return defaults[name] ? t(defaults[name]) : name;
  };

  const handleCreateTask = async (columnId: string) => {
    const title = await showCustomPrompt(t('enter_task_title'));
    if (!title) return;
    if (!workspaceId || !boardId || !token) {
      // @ts-ignore
      if (window._showToast) window._showToast(t('init_error'), 'error');
      return;
    }
    try {
      const response = await fetch(`${API_BASE_URL}/tasks`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, columnId, workspaceId, boardId, priority: 4 })
      });
      if (response.ok) {
        const newTask = await response.json();
        onTasksChange([...tasks, newTask]);
      } else {
        // @ts-ignore
        if (window._showToast) window._showToast(t('error'), 'error');
      }
    } catch (err) { 
      console.error(err); 
      // @ts-ignore
      if (window._showToast) window._showToast(t('error'), 'error');
    }
  };

  const handleCreateColumn = async () => {
    const name = await showCustomPrompt(t('enter_column_name'));
    if (!name) return;
    if (!boardId || !token) {
      // @ts-ignore
      if (window._showToast) window._showToast(t('init_error'), 'error');
      return;
    }
    try {
      const response = await fetch(`${API_BASE_URL}/boards/${boardId}/columns`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      if (response.ok) {
        const boardResp = await fetch(`${API_BASE_URL}/boards/${boardId}`, { headers: { 'Authorization': `Bearer ${token}` } });
        if (boardResp.ok) {
          const boardData = await boardResp.json();
          onColumnsChange(boardData.columns);
        }
      } else {
        // @ts-ignore
        if (window._showToast) window._showToast(t('error'), 'error');
      }
    } catch (err) { 
      console.error(err); 
      // @ts-ignore
      if (window._showToast) window._showToast(t('error'), 'error');
    }
  };

  const handleDeleteColumn = async (columnId: string) => {
    if (!await showCustomConfirm(t('confirm_delete_column'))) return;
    try {
      const response = await fetch(`${API_BASE_URL}/columns/${columnId}`, {
        method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        onColumnsChange(columns.filter(c => c.id !== columnId));
      } else {
        const data = await response.json();
        // @ts-ignore
        if (window._showToast) window._showToast(data.error || t('error'), 'error');
      }
    } catch (err) {
      console.error(err);
      // @ts-ignore
      if (window._showToast) window._showToast(t('error'), 'error');
    }
  };

  useEffect(() => {
    // The mobile FAB creates a task in the column currently on screen.
    (window as any)._triggerCreateTask = () => {
      if (columns.length > 0) handleCreateTask((columns[activeIdx] || columns[0]).id);
    };
    (window as any)._triggerCreateColumn = () => handleCreateColumn();
    return () => {
      (window as any)._triggerCreateTask = undefined;
      (window as any)._triggerCreateColumn = undefined;
    };
  }, [columns, boardId, tasks, activeIdx]);

  useEffect(() => {
    if (editingColumnId && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); }
  }, [editingColumnId]);

  const startEditingColumn = (column: Column) => { setEditingColumnId(column.id); setTempColumnName(column.name); };
  const saveColumnName = (id: string) => {
    if (tempColumnName.trim()) onColumnsChange(columns.map(col => col.id === id ? { ...col, name: tempColumnName } : col));
    setEditingColumnId(null);
  };

  const handleUpdateTaskColumn = async (taskId: string, newColumnId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || task.columnId === newColumnId) return;

    // Trigger haptic feedback
    if (window.Telegram?.WebApp?.HapticFeedback) {
      window.Telegram.WebApp.HapticFeedback.impactOccurred('medium');
    }

    const oldTasks = [...tasks];
    onTasksChange(tasks.map(t => t.id === taskId ? { ...t, columnId: newColumnId } : t));
    try {
      const response = await fetch(`${API_BASE_URL}/tasks/${taskId}`, {
        method: 'PATCH', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ columnId: newColumnId })
      });
      if (!response.ok) { onTasksChange(oldTasks); await showCustomAlert(t('failed_to_move_task')); }
    } catch (err) { console.error(err); onTasksChange(oldTasks); }
  };

  const onDragStart = (e: React.DragEvent, taskId: string) => {
    e.dataTransfer.setData('taskId', taskId);
    e.dataTransfer.effectAllowed = 'move';
    const target = e.currentTarget as HTMLElement;
    target.style.opacity = '0.4';
  };

  const onDragEnd = (e: React.DragEvent) => { (e.currentTarget as HTMLElement).style.opacity = '1'; };
  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; (e.currentTarget as HTMLElement).classList.add('bg-brand-accent/5'); };
  const onDragLeave = (e: React.DragEvent) => { (e.currentTarget as HTMLElement).classList.remove('bg-brand-accent/5'); };
  const onDrop = (e: React.DragEvent, columnId: string) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).classList.remove('bg-brand-accent/5');
    const taskId = e.dataTransfer.getData('taskId');
    if (taskId) handleUpdateTaskColumn(taskId, columnId);
  };

  const BulkActionBar = () => (
    <AnimatePresence>
      {isBulkMode && (
        <motion.div 
          initial={{ y: 100, x: '-50%' }}
          animate={{ y: 0, x: '-50%' }}
          exit={{ y: 100, x: '-50%' }}
          className="fixed bottom-28 left-1/2 z-50 bg-brand-text text-white px-5 sm:px-6 py-4 rounded-[24px] shadow-brand-2xl flex items-center gap-3 sm:gap-6 w-[calc(100vw-2rem)] max-w-md justify-between border border-white/10 backdrop-blur-md"
        >
          <div className="flex items-center gap-4">
            <button onClick={() => { setIsBulkMode(false); setSelectedTaskIds([]); }} className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center hover:bg-white/20 transition-all"><X size={20} /></button>
            <div className="flex flex-col">
              <span className="text-[10px] font-medium uppercase tracking-widest opacity-60 leading-none">{t('selected')}</span>
              <span className="text-lg font-medium">{selectedTaskIds.length}</span>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <button 
              onClick={async () => {
                if (!await showCustomConfirm(t('confirm_delete_selected'))) return;
                // Simplified for now: sequential deletes. In production, we'd want a bulk API.
                for (const id of selectedTaskIds) {
                  await fetch(`${API_BASE_URL}/tasks/${id}`, {
                    method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` }
                  });
                }
                onTasksChange(tasks.filter(t => !selectedTaskIds.includes(t.id)));
                setIsBulkMode(false);
                setSelectedTaskIds([]);
              }}
              className="w-12 h-12 rounded-2xl bg-brand-danger/20 text-brand-danger flex items-center justify-center hover:bg-brand-danger/30 transition-all border border-brand-danger/20"
            >
              <Trash2 size={20} />
            </button>
            
            <div className="relative group">
              <button className="h-12 px-6 rounded-2xl bg-brand-accent text-white font-medium text-xs uppercase tracking-widest flex items-center gap-3 shadow-brand hover:scale-[1.02] active:scale-95 transition-all">
                {t('move_to')} <ChevronDown size={16} />
              </button>
              <div className="absolute bottom-full right-0 mb-3 w-48 bg-surface text-brand-text border border-brand-border/60 rounded-2xl shadow-brand-2xl py-2 hidden group-hover:block animate-in fade-in slide-in-from-bottom-2">
                {columns.map(col => (
                  <button
                    key={col.id}
                    onClick={async () => {
                      for (const id of selectedTaskIds) {
                        await fetch(`${API_BASE_URL}/tasks/${id}`, {
                          method: 'PATCH', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                          body: JSON.stringify({ columnId: col.id })
                        });
                      }
                      onTasksChange(tasks.map(t => selectedTaskIds.includes(t.id) ? { ...t, columnId: col.id } : t));
                      setIsBulkMode(false);
                      setSelectedTaskIds([]);
                    }}
                    className="w-full px-5 py-3 text-left text-xs font-medium uppercase tracking-widest hover:bg-brand-accent/5 hover:text-brand-accent transition-all"
                  >
                    {translateColumnName(col.name)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative h-full flex flex-col overflow-hidden group/board">
      {/* Global Desktop Navigation Arrows */}
      {breakpoint === 'wide' && canScrollLeft && (
        <button 
          onClick={() => scrollBoard('left')}
          className="absolute left-4 top-1/2 -translate-y-1/2 w-14 h-14 flex items-center justify-center rounded-2xl bg-surface/90 backdrop-blur-xl border border-brand-border/40 shadow-brand-xl hover:bg-brand-accent hover:text-white transition-all z-30 active:scale-90"
        >
          <ChevronLeft size={32} />
        </button>
      )}
      {breakpoint === 'wide' && canScrollRight && (
        <button 
          onClick={() => scrollBoard('right')}
          className="absolute right-4 top-1/2 -translate-y-1/2 w-14 h-14 flex items-center justify-center rounded-2xl bg-surface/90 backdrop-blur-xl border border-brand-border/40 shadow-brand-xl hover:bg-brand-accent hover:text-white transition-all z-30 active:scale-90"
        >
          <ChevronRight size={32} />
        </button>
      )}

      {/* Mobile column switcher: swipe stays the primary gesture, the tab
          strip shows where you are and jumps on tap — nothing overlays cards. */}
      {breakpoint !== 'wide' && columns.length > 0 && (
        <div ref={tabsRef} className="flex gap-2 px-6 pt-1 pb-3 overflow-x-auto scrollbar-hide shrink-0">
          {columns.map((col, i) => {
            const count = tasks.filter((task) => task.columnId === col.id).length;
            const active = i === activeIdx;
            return (
              <button
                key={col.id}
                onClick={() => { setActiveIdx(i); scrollToIndex(i); }}
                className={cn(
                  "flex items-center gap-2 pl-4 pr-2 py-2 rounded-full border whitespace-nowrap transition-all active:scale-95 text-[11px] font-medium uppercase tracking-wider",
                  active
                    ? "bg-brand-accent text-white border-transparent shadow-brand-sm"
                    : "bg-surface text-brand-muted border-brand-border/60"
                )}
              >
                {translateColumnName(col.name)}
                <span className={cn(
                  "min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold flex items-center justify-center",
                  active ? "bg-white/25" : "bg-surface2 text-brand-muted/70"
                )}>
                  {count}
                </span>
              </button>
            );
          })}
          {/* Column creation moved here from the FAB (FAB now adds a task). */}
          <button
            onClick={handleCreateColumn}
            title={t('add_column')}
            className="w-9 h-9 shrink-0 rounded-full border border-dashed border-brand-border/80 bg-surface text-brand-muted flex items-center justify-center active:scale-90 transition-all hover:text-brand-accent hover:border-brand-accent/50"
          >
            <Plus size={16} />
          </button>
        </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        modifiers={[restrictToHorizontalAxis]}
      >
        <div 
          ref={scrollRef}
          onScroll={checkScroll}
          className={cn(
            "flex overflow-x-auto pb-12 h-full scroll-smooth", 
            breakpoint === 'wide' ? "gap-6 px-4 custom-scrollbar" : "gap-0 px-0 snap-x snap-mandatory scrollbar-hide"
          )}
        >
          <SortableContext items={columns.map(c => c.id)} strategy={horizontalListSortingStrategy}>
            {columns.map((column) => (
              <SortableColumn
                key={column.id}
                column={column}
                breakpoint={breakpoint}
                boardColor={boardColor}
                editingColumnId={editingColumnId}
                tempColumnName={tempColumnName}
                setTempColumnName={setTempColumnName}
                saveColumnName={saveColumnName}
                startEditingColumn={startEditingColumn}
                handleDeleteColumn={handleDeleteColumn}
                handleCreateTask={handleCreateTask}
                tasks={tasks}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                translateColumnName={translateColumnName}
                t={t}
                inputRef={inputRef}
                selectedTaskIds={selectedTaskIds}
                isBulkMode={isBulkMode}
                onSelectTask={onSelectTask}
                setSelectedTaskIds={setSelectedTaskIds}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                setIsBulkMode={setIsBulkMode}
              />
            ))}
          </SortableContext>
        </div>

        <DragOverlay dropAnimation={{
          sideEffects: defaultDropAnimationSideEffects({
            styles: {
              active: {
                opacity: '0.5',
              },
            },
          }),
        }}>
          {activeId ? (
            <div className="w-[320px] opacity-80 pointer-events-none">
              <SortableColumn
                column={columns.find(c => c.id === activeId)}
                breakpoint={breakpoint}
                boardColor={boardColor}
                editingColumnId={null}
                tempColumnName=""
                setTempColumnName={() => {}}
                saveColumnName={() => {}}
                startEditingColumn={() => {}}
                handleDeleteColumn={() => {}}
                handleCreateTask={() => {}}
                tasks={tasks}
                onDragOver={() => {}}
                onDragLeave={() => {}}
                onDrop={() => {}}
                translateColumnName={translateColumnName}
                t={t}
                inputRef={null}
                selectedTaskIds={selectedTaskIds}
                isBulkMode={isBulkMode}
                onSelectTask={onSelectTask}
                setSelectedTaskIds={setSelectedTaskIds}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                setIsBulkMode={setIsBulkMode}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      <BulkActionBar />
    </div>
  );
});

export default KanbanBoard;
