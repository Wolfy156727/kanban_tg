import { useState, useEffect, useRef, useMemo, memo } from 'react';
import { createPortal } from 'react-dom';
import {
  Clock, CheckCircle2, Circle, User as UserIcon, Plus,
  AlertCircle, Calendar, Pencil, Check, ChevronLeft,
  ChevronRight, Layout, X, Trash2, ChevronDown, MoreHorizontal,
  Play, CalendarClock, Undo2, ExternalLink, Flame
} from 'lucide-react';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { showCustomConfirm, showCustomPrompt } from './Dialogs';
import { buildSmartColumns, dueInfo, periodLabelKey, type PlannedPeriod, type SmartColumn } from '../utils/taskTime';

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
  completedAt?: string;
  updatedAt?: string;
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

/** Prominent due-date chip: «Сегодня, 14:00» / «Завтра» / «Просрочено на 3 дня» / «Без срока». */
const DueChip = ({ task, t }: { task: any, t: any }) => {
  const info = dueInfo(task.dueAt, t);
  const styles: Record<string, string> = {
    overdue: 'bg-red-500/10 text-red-500 border-red-500/30',
    today: 'bg-brand-accent/10 text-brand-accent border-brand-accent/30',
    future: 'bg-surface2 text-brand-muted border-brand-border/60',
    none: 'bg-surface2 text-brand-muted/50 border-brand-border/40',
  };
  return (
    <div className={cn("flex items-center gap-1.5 px-2.5 py-1 rounded-lg border shadow-sm", styles[info.bucket])}>
      {info.bucket === 'overdue' ? <Flame size={10} strokeWidth={3} /> : <Clock size={10} strokeWidth={2.5} />}
      <span className="text-[10px] font-semibold tracking-wide whitespace-nowrap">{info.label}</span>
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
  onQuickMenu,
  t
}: any) => {
  const overdue = !isDone && dueInfo(task.dueAt, t).bucket === 'overdue';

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
      exit={{ opacity: 0, scale: 0.95 }}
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
        isSelected
          ? "border-brand-accent ring-2 ring-brand-accent/20"
          : overdue
            ? "border-red-500/40 ring-1 ring-red-500/10 hover:border-red-500/60"
            : "border-brand-border/60 hover:border-brand-accent/40"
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

      <div className="flex justify-between items-start gap-3 relative z-10">
        <div className="flex-1 space-y-2.5 min-w-0">
          {task.labels && task.labels.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {task.labels.map((l: any) => (
                <div key={l.label.id} className="px-2.5 py-0.5 rounded-full text-[8px] font-medium uppercase tracking-[0.15em] text-white shadow-sm ring-2 ring-white/10" style={{ backgroundColor: l.label.color }}>{l.label.name}</div>
              ))}
            </div>
          )}
          <h4 className={cn("text-[14px] font-medium leading-[1.4] transition-colors tracking-tight whitespace-pre-wrap", isDone ? "text-brand-muted line-through decoration-brand-muted/40" : "text-brand-text group-hover:text-brand-accent")}>{task.title}</h4>
        </div>
        {!isBulkMode && (
          <button
            onClick={(e) => { e.stopPropagation(); onQuickMenu(task, e.clientX, e.clientY); }}
            className="w-8 h-8 rounded-xl bg-surface2/80 flex items-center justify-center text-brand-muted/60 hover:text-brand-accent hover:bg-brand-accent/10 transition-all shrink-0 active:scale-90"
          >
            <MoreHorizontal size={16} />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5 mt-auto relative z-10 border-t border-brand-border/30 pt-4">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-brand-accent/5 border border-brand-border/60 flex items-center justify-center text-brand-accent text-[11px] font-medium uppercase overflow-hidden shadow-inner shrink-0">
            {task.assignee?.firstName?.charAt(0) || <UserIcon size={14} className="opacity-40" />}
          </div>
          <DueChip task={task} t={t} />
        </div>
        <PriorityBadge priority={task.priority} t={t} />
      </div>
    </motion.div>
  );
});

const PLANNED_PERIODS: PlannedPeriod[] = ['24h', 'tomorrow', '3d', '7d', 'week', 'next_week', 'all', 'date'];

const SortableColumn = ({
  smartCol,
  breakpoint,
  boardColor,
  editingColumnId,
  tempColumnName,
  setTempColumnName,
  saveColumnName,
  startEditingColumn,
  handleDeleteColumn,
  handleCreateTask,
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
  setIsBulkMode,
  onQuickMenu,
  plannedPeriod,
  setPlannedPeriod,
  customDate,
  setCustomDate,
}: any) => {
  const col: SmartColumn = smartCol;
  const isVirtual = col.kind === 'overdue' || col.kind === 'today';
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: col.id, disabled: isVirtual });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const dateInputRef = useRef<HTMLInputElement>(null);
  const canDrop = Boolean(col.physicalId);
  const headerAccent = col.kind === 'overdue' ? '#EF4444' : boardColor;

  const emptyText =
    col.kind === 'today' ? t('empty_today')
    : col.kind === 'planned' ? t('empty_planned')
    : col.kind === 'done' ? t('empty_done')
    : t('empty_inprogress');

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex flex-col shrink-0 snap-center relative",
        breakpoint === 'wide' ? "flex-1 min-w-[320px] max-w-[600px] px-0" : "w-full px-4"
      )}
    >
      <div className="flex items-center justify-between px-3 mb-3 sticky top-0 bg-bg/90 backdrop-blur-xl z-10 py-3 border-b border-brand-border/10 rounded-b-[24px] shadow-sm">
        <div className="absolute top-0 left-0 right-0 h-1 rounded-full opacity-80" style={{ backgroundColor: headerAccent }} />

        {!isVirtual ? (
          <div
            {...attributes}
            {...listeners}
            className="p-2 cursor-grab active:cursor-grabbing text-brand-muted/40 hover:text-brand-accent transition-colors shrink-0 -ml-2"
          >
            <Layout size={16} />
          </div>
        ) : (
          <div className="p-2 shrink-0 -ml-2 text-brand-muted/40">
            {col.kind === 'overdue' ? <Flame size={16} className="text-red-500" /> : <Calendar size={16} className="text-brand-accent" />}
          </div>
        )}

        <div className="flex items-center gap-4 flex-1 min-w-0">
          {editingColumnId === col.id ? (
            <div className="flex items-center gap-2 flex-1 animate-in zoom-in-95 duration-200">
              <input
                ref={inputRef} value={tempColumnName} onChange={(e) => setTempColumnName(e.target.value)}
                onBlur={() => saveColumnName(col.id)} onKeyDown={(e) => e.key === 'Enter' && saveColumnName(col.id)}
                className="bg-surface border-2 border-brand-accent px-4 py-2 rounded-xl text-sm font-medium uppercase tracking-tight text-brand-text w-full outline-none shadow-brand-sm"
              />
              <button onClick={() => saveColumnName(col.id)} className="w-10 h-10 rounded-xl bg-brand-success/10 text-brand-success flex items-center justify-center shrink-0 active:scale-90 transition-all"><Check size={20} strokeWidth={3} /></button>
            </div>
          ) : (
            <div className="flex flex-col min-w-0 flex-1">
              <h3 className={cn("font-medium text-sm uppercase tracking-tight truncate leading-none mb-1.5", col.kind === 'overdue' ? "text-red-500" : "text-brand-text")} title={translateColumnName(col.name)}>{translateColumnName(col.name)}</h3>
              <div className="flex items-center gap-2">
                <div className={cn("w-1.5 h-1.5 rounded-full shadow-[0_0_8px_rgba(79,70,229,0.5)]", col.kind === 'overdue' ? "bg-red-500" : "bg-brand-accent")} />
                <span className="text-[10px] font-medium text-brand-muted/60 uppercase tracking-widest truncate">
                  {col.tasks.length} {t('items')}
                  {col.kind === 'planned' && ` · ${t(periodLabelKey(plannedPeriod))}`}
                </span>
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0 ml-3">
          {!isVirtual && editingColumnId !== col.id && (
            <>
              {col.tasks.length === 0 && col.kind !== 'planned' && (
                <button onClick={() => handleDeleteColumn(col.id)} className="w-10 h-10 text-brand-muted hover:text-brand-danger transition-all rounded-xl hover:bg-brand-danger/5 flex items-center justify-center active:scale-90"><Trash2 size={16} /></button>
              )}
              <button onClick={() => startEditingColumn({ id: col.id, name: col.name })} className="w-10 h-10 text-brand-muted hover:text-brand-accent transition-all rounded-xl hover:bg-brand-accent/5 flex items-center justify-center active:scale-90"><Pencil size={16} /></button>
            </>
          )}
          {canDrop && (
            <button onClick={() => handleCreateTask(col)} className="w-10 h-10 bg-brand-accent/10 text-brand-accent hover:bg-brand-accent hover:text-white transition-all rounded-xl flex items-center justify-center active:scale-90 shadow-sm"><Plus size={22} /></button>
          )}
        </div>
      </div>

      {/* Period filter — only in «Запланировано»; the active period is always visible. */}
      {col.kind === 'planned' && (
        <div className="flex gap-1.5 px-2 pb-3 overflow-x-auto scrollbar-hide">
          {PLANNED_PERIODS.map((p) => (
            <button
              key={p}
              onClick={() => {
                if (p === 'date') {
                  (dateInputRef.current as any)?.showPicker?.() || dateInputRef.current?.focus();
                  return;
                }
                setPlannedPeriod(p);
              }}
              className={cn(
                "px-3 py-1.5 rounded-full text-[9px] font-semibold uppercase tracking-wider whitespace-nowrap border transition-all active:scale-95 relative",
                plannedPeriod === p
                  ? "bg-brand-accent text-white border-transparent shadow-sm"
                  : "bg-surface text-brand-muted border-brand-border/50"
              )}
            >
              {p === 'date' && plannedPeriod === 'date' && customDate
                ? new Date(customDate).toLocaleDateString([], { day: 'numeric', month: 'short' })
                : t(periodLabelKey(p))}
              {p === 'date' && (
                <input
                  ref={dateInputRef}
                  type="date"
                  value={customDate || ''}
                  onChange={(e) => { setCustomDate(e.target.value); setPlannedPeriod('date'); }}
                  className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                />
              )}
            </button>
          ))}
        </div>
      )}

      <div
        onDragOver={canDrop ? onDragOver : undefined}
        onDragLeave={canDrop ? onDragLeave : undefined}
        onDrop={canDrop ? (e: any) => onDrop(e, col) : undefined}
        className="space-y-4 overflow-y-auto flex-1 px-1 scrollbar-hide pb-20 min-h-[500px] rounded-[28px]"
      >
        <AnimatePresence initial={false}>
          {col.tasks.map((task: any) => (
            <TaskCard
              key={task.id}
              task={task}
              isDone={col.kind === 'done'}
              isSelected={selectedTaskIds.includes(task.id)}
              isBulkMode={isBulkMode}
              onSelectTask={onSelectTask}
              setSelectedTaskIds={setSelectedTaskIds}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              setIsBulkMode={setIsBulkMode}
              onQuickMenu={onQuickMenu}
              t={t}
            />
          ))}
        </AnimatePresence>

        {col.tasks.length === 0 && (
          <div className="mt-4 border-2 border-dashed border-brand-border/40 rounded-[28px] bg-surface2/20 px-6 py-10 text-center">
            <p className="text-[12px] leading-relaxed text-brand-muted/70 font-medium mb-5 whitespace-pre-line">{emptyText}</p>
            {canDrop && (
              <button
                onClick={() => handleCreateTask(col)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-surface border border-brand-border/60 text-brand-accent text-[10px] font-semibold uppercase tracking-widest hover:border-brand-accent/40 transition-all active:scale-95 shadow-sm"
              >
                <Plus size={14} /> {t('add_task')}
              </button>
            )}
            {col.kind === 'planned' && (col as any).hiddenByFilter > 0 && (
              <p className="text-[10px] text-brand-muted/50 mt-4">{t('planned_hidden', { count: (col as any).hiddenByFilter })}</p>
            )}
          </div>
        )}
        {col.tasks.length > 0 && col.kind === 'planned' && (col as any).hiddenByFilter > 0 && (
          <p className="text-center text-[10px] text-brand-muted/50 py-2">{t('planned_hidden', { count: (col as any).hiddenByFilter })}</p>
        )}
      </div>
    </div>
  );
};

const KanbanBoard = memo(({
  token, workspaceId, boardId, columns, tasks, boardColor = '#2563EB',
  onTasksChange, onColumnsChange, onSelectTask, onTaskPatch, onTaskDelete
}: {
  token: string, workspaceId: string | null, boardId: string | null,
  columns: Column[], tasks: Task[], boardColor?: string,
  onTasksChange: (tasks: Task[]) => void, onColumnsChange: (cols: Column[]) => void,
  onSelectTask: (task: Task) => void,
  onTaskPatch?: (taskId: string, updates: any) => Promise<void>,
  onTaskDelete?: (taskId: string) => Promise<void>,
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
  const [quickMenu, setQuickMenu] = useState<{ task: any; x: number; y: number } | null>(null);
  const [dueEditing, setDueEditing] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Planned-column period filter (persisted per board).
  const [plannedPeriod, setPlannedPeriodState] = useState<PlannedPeriod>(
    () => (localStorage.getItem(`planned_period_${boardId}`) as PlannedPeriod) || '7d'
  );
  const [customDate, setCustomDate] = useState<string | null>(
    () => localStorage.getItem(`planned_date_${boardId}`)
  );
  const setPlannedPeriod = (p: PlannedPeriod) => {
    setPlannedPeriodState(p);
    if (boardId) localStorage.setItem(`planned_period_${boardId}`, p);
  };
  useEffect(() => {
    if (boardId && customDate) localStorage.setItem(`planned_date_${boardId}`, customDate);
  }, [customDate, boardId]);

  // Re-bucket the board when the day flips or time passes (overdue detection).
  useEffect(() => {
    const iv = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(iv);
  }, []);

  const smartColumns = useMemo(
    () => buildSmartColumns(columns, tasks, plannedPeriod, customDate, t as any, new Date(nowTick)),
    [columns, tasks, plannedPeriod, customDate, t, nowTick]
  );

  const plannedColId = useMemo(() => smartColumns.find((c) => c.kind === 'planned')?.physicalId ?? null, [smartColumns]);
  const doneColId = useMemo(() => smartColumns.find((c) => c.kind === 'done')?.physicalId ?? null, [smartColumns]);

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
      const isPhysical = (id: string) => columns.some((col) => col.id === id);
      if (!isPhysical(active.id as string) || !isPhysical(over.id as string)) return;
      const oldIndex = columns.findIndex((col) => col.id === active.id);
      const newIndex = columns.findIndex((col) => col.id === over.id);

      const newColumns = arrayMove(columns, oldIndex, newIndex);
      onColumnsChange(newColumns);

      if (boardId) {
        localStorage.setItem(`column_order_${boardId}`, JSON.stringify(newColumns.map(c => c.id)));
      }
    }
  };

  const checkScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, scrollWidth, offsetWidth } = scrollRef.current;
      setCanScrollLeft(scrollLeft > 1);
      setCanScrollRight(Math.ceil(scrollLeft + offsetWidth) < scrollWidth - 1);
      if (breakpoint !== 'wide' && offsetWidth > 0) {
        const idx = Math.min(Math.max(Math.round(scrollLeft / offsetWidth), 0), Math.max(smartColumns.length - 1, 0));
        setActiveIdx((prev) => (prev === idx ? prev : idx));
      }
    }
  };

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
  }, [columns, tasks]);

  const scrollBoard = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const { offsetWidth } = scrollRef.current;
      const scrollAmount = breakpoint === 'wide' ? Math.max(350, offsetWidth * 0.4) : offsetWidth * 0.8;
      scrollRef.current.scrollBy({ left: direction === 'left' ? -scrollAmount : scrollAmount, behavior: 'smooth' });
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

  /** Create a task inside a smart column: «Сегодня» pre-fills today's date. */
  const handleCreateTask = async (smartCol: SmartColumn) => {
    const columnId = smartCol.physicalId;
    if (!columnId) return;
    const title = await showCustomPrompt(t('enter_task_title'));
    if (!title) return;
    if (!workspaceId || !boardId || !token) {
      // @ts-ignore
      if (window._showToast) window._showToast(t('init_error'), 'error');
      return;
    }
    const body: any = { title, columnId, workspaceId, boardId, priority: 4 };
    if (smartCol.kind === 'today') {
      const endOfDay = new Date();
      endOfDay.setHours(18, 0, 0, 0);
      body.dueAt = endOfDay.toISOString();
    }
    try {
      const response = await fetch(`${API_BASE_URL}/tasks`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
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
    (window as any)._triggerCreateTask = () => {
      const target = smartColumns.find((c) => c.kind === 'today') || smartColumns.find((c) => c.physicalId);
      if (target) handleCreateTask(target);
    };
    (window as any)._triggerCreateColumn = () => handleCreateColumn();
    return () => {
      (window as any)._triggerCreateTask = undefined;
      (window as any)._triggerCreateColumn = undefined;
    };
  }, [smartColumns, boardId, tasks]);

  useEffect(() => {
    if (editingColumnId && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); }
  }, [editingColumnId]);

  const startEditingColumn = (column: Column) => { setEditingColumnId(column.id); setTempColumnName(column.name); };
  const saveColumnName = (id: string) => {
    if (tempColumnName.trim()) onColumnsChange(columns.map(col => col.id === id ? { ...col, name: tempColumnName } : col));
    setEditingColumnId(null);
  };

  const patchTask = async (taskId: string, updates: any) => {
    if (window.Telegram?.WebApp?.HapticFeedback) {
      window.Telegram.WebApp.HapticFeedback.impactOccurred('medium');
    }
    if (onTaskPatch) {
      await onTaskPatch(taskId, updates);
      return;
    }
    // Fallback without the optimistic hook (should not happen in the app).
    await fetch(`${API_BASE_URL}/tasks/${taskId}`, {
      method: 'PATCH', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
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
  const onDrop = (e: React.DragEvent, smartCol: SmartColumn) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).classList.remove('bg-brand-accent/5');
    const taskId = e.dataTransfer.getData('taskId');
    if (!taskId || !smartCol.physicalId) return;
    const task = tasks.find((x) => x.id === taskId);
    if (!task) return;
    const updates: any = {};
    if (task.columnId !== smartCol.physicalId) updates.columnId = smartCol.physicalId;
    if (smartCol.kind === 'today' && dueInfo(task.dueAt, t as any).bucket !== 'today') {
      const endOfDay = new Date();
      endOfDay.setHours(18, 0, 0, 0);
      updates.dueAt = endOfDay.toISOString();
    }
    if (Object.keys(updates).length > 0) patchTask(taskId, updates);
  };

  // ---- Quick actions menu ----------------------------------------------------

  const closeMenu = () => { setQuickMenu(null); setDueEditing(false); };

  const quickAction = async (fn: () => Promise<void>) => {
    closeMenu();
    await fn();
  };

  const QuickMenu = () => {
    if (!quickMenu) return null;
    const { task } = quickMenu;
    const MENU_W = 260;
    const left = Math.min(Math.max(8, quickMenu.x - MENU_W + 20), window.innerWidth - MENU_W - 8);
    const top = Math.min(quickMenu.y + 8, window.innerHeight - 380);
    const isDoneTask = task.columnId === doneColId;

    const tomorrow = () => {
      const d = task.dueAt ? new Date(task.dueAt) : new Date();
      const target = new Date();
      target.setDate(target.getDate() + 1);
      target.setHours(task.dueAt ? d.getHours() : 10, task.dueAt ? d.getMinutes() : 0, 0, 0);
      return target.toISOString();
    };

    // "Do today" keeps the task's clock time when it hasn't passed yet,
    // otherwise makes it date-only so it sits in «Сегодня» all day.
    const todayDue = () => {
      const target = new Date();
      if (task.dueAt) {
        const d = new Date(task.dueAt);
        target.setHours(d.getHours(), d.getMinutes(), 0, 0);
        if (target.getTime() <= Date.now()) target.setHours(0, 0, 0, 0);
      } else {
        target.setHours(0, 0, 0, 0);
      }
      return target.toISOString();
    };

    const items: { icon: any; label: string; danger?: boolean; hidden?: boolean; onClick: () => void }[] = [
      { icon: Play, label: t('qa_today'), hidden: isDoneTask || dueInfo(task.dueAt, t as any).bucket === 'today', onClick: () => quickAction(() => patchTask(task.id, { dueAt: todayDue() })) },
      { icon: CheckCircle2, label: t('qa_complete'), hidden: isDoneTask || !doneColId, onClick: () => quickAction(() => patchTask(task.id, { columnId: doneColId })) },
      { icon: CalendarClock, label: t('qa_tomorrow'), hidden: isDoneTask, onClick: () => quickAction(() => patchTask(task.id, { dueAt: tomorrow() })) },
      { icon: Undo2, label: t('qa_to_planned'), hidden: isDoneTask || task.columnId === plannedColId || !plannedColId, onClick: () => quickAction(() => patchTask(task.id, { columnId: plannedColId })) },
      { icon: ExternalLink, label: t('qa_open'), onClick: () => { closeMenu(); onSelectTask(task); } },
      { icon: Trash2, label: t('qa_delete'), danger: true, onClick: async () => { closeMenu(); if (await showCustomConfirm(t('confirm_delete_task'))) await onTaskDelete?.(task.id); } },
    ];

    return createPortal(
      <>
        <div className="fixed inset-0 z-[140] bg-brand-text/10 backdrop-blur-[2px]" onClick={closeMenu} />
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 4 }} animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.12 }}
          style={{ top, left, width: MENU_W }}
          className="fixed z-[150] bg-surface border border-brand-border/60 rounded-[24px] shadow-brand-2xl p-2 overflow-hidden"
        >
          <p className="px-4 pt-3 pb-2 text-[10px] font-medium text-brand-muted/60 truncate">{task.title}</p>
          {items.filter((i) => !i.hidden).map((item) => (
            <button
              key={item.label}
              onClick={item.onClick}
              className={cn(
                "w-full px-4 py-3 flex items-center gap-3 rounded-2xl text-left text-[12px] font-medium transition-all",
                item.danger ? "text-brand-danger hover:bg-brand-danger/5" : "text-brand-text hover:bg-brand-accent/5 hover:text-brand-accent"
              )}
            >
              <item.icon size={16} className="shrink-0" />
              {item.label}
            </button>
          ))}
          {/* Изменить срок — inline datetime editor */}
          {!isDoneTask && (
            dueEditing ? (
              <div className="px-3 py-2">
                <input
                  type="datetime-local"
                  autoFocus
                  defaultValue={task.dueAt ? (() => { const d = new Date(task.dueAt); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; })() : ''}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const iso = new Date(e.target.value).toISOString();
                    quickAction(() => patchTask(task.id, { dueAt: iso }));
                  }}
                  className="w-full bg-surface2 border border-brand-border/60 rounded-xl px-3 py-2.5 text-[12px] text-brand-text outline-none focus:border-brand-accent"
                />
              </div>
            ) : (
              <button
                onClick={() => setDueEditing(true)}
                className="w-full px-4 py-3 flex items-center gap-3 rounded-2xl text-left text-[12px] font-medium text-brand-text hover:bg-brand-accent/5 hover:text-brand-accent transition-all"
              >
                <Calendar size={16} className="shrink-0" />
                {t('qa_change_due')}
              </button>
            )
          )}
        </motion.div>
      </>,
      document.body
    );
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
      {breakpoint !== 'wide' && smartColumns.length > 1 && (
        <div ref={tabsRef} className="flex gap-2 px-6 pt-1 pb-3 overflow-x-auto scrollbar-hide shrink-0">
          {smartColumns.map((col, i) => {
            const active = i === activeIdx;
            const isOver = col.kind === 'overdue';
            return (
              <button
                key={col.id}
                onClick={() => { setActiveIdx(i); scrollToIndex(i); }}
                className={cn(
                  "flex items-center gap-2 pl-4 pr-2 py-2 rounded-full border whitespace-nowrap transition-all active:scale-95 text-[11px] font-medium uppercase tracking-wider",
                  active
                    ? isOver ? "bg-red-500 text-white border-transparent shadow-brand-sm" : "bg-brand-accent text-white border-transparent shadow-brand-sm"
                    : isOver ? "bg-red-500/10 text-red-500 border-red-500/30" : "bg-surface text-brand-muted border-brand-border/60"
                )}
              >
                {translateColumnName(col.name)}
                <span className={cn(
                  "min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold flex items-center justify-center",
                  active ? "bg-white/25" : isOver ? "bg-red-500/15" : "bg-surface2 text-brand-muted/70"
                )}>
                  {col.tasks.length}
                </span>
              </button>
            );
          })}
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
          <SortableContext items={smartColumns.map(c => c.id)} strategy={horizontalListSortingStrategy}>
            {smartColumns.map((smartCol) => (
              <SortableColumn
                key={smartCol.id}
                smartCol={smartCol}
                breakpoint={breakpoint}
                boardColor={boardColor}
                editingColumnId={editingColumnId}
                tempColumnName={tempColumnName}
                setTempColumnName={setTempColumnName}
                saveColumnName={saveColumnName}
                startEditingColumn={startEditingColumn}
                handleDeleteColumn={handleDeleteColumn}
                handleCreateTask={handleCreateTask}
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
                onQuickMenu={(task: any, x: number, y: number) => setQuickMenu({ task, x, y })}
                plannedPeriod={plannedPeriod}
                setPlannedPeriod={setPlannedPeriod}
                customDate={customDate}
                setCustomDate={setCustomDate}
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
              {(() => {
                const col = smartColumns.find(c => c.id === activeId);
                if (!col) return null;
                return (
                  <SortableColumn
                    smartCol={col}
                    breakpoint={breakpoint}
                    boardColor={boardColor}
                    editingColumnId={null}
                    tempColumnName=""
                    setTempColumnName={() => {}}
                    saveColumnName={() => {}}
                    startEditingColumn={() => {}}
                    handleDeleteColumn={() => {}}
                    handleCreateTask={() => {}}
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
                    onQuickMenu={() => {}}
                    plannedPeriod={plannedPeriod}
                    setPlannedPeriod={() => {}}
                    customDate={customDate}
                    setCustomDate={() => {}}
                  />
                );
              })()}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      <QuickMenu />
      <BulkActionBar />
    </div>
  );
});

export default KanbanBoard;
