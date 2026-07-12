/**
 * Time semantics of the smart board: which display column a task belongs to,
 * how its due date reads on the card, and how tasks sort inside columns.
 * Everything is computed from dueAt at render time, so the board reshuffles
 * itself when a new day comes — no background migrations of column ids.
 */

export type PlannedPeriod = 'tomorrow' | '24h' | '3d' | '7d' | 'week' | 'next_week' | 'all' | 'date';

export interface DueInfo {
  bucket: 'overdue' | 'today' | 'future' | 'none';
  /** Card chip text, e.g. «Сегодня, 14:00» / «Завтра» / «Просрочено на 3 дня» */
  label: string;
  /** Days overdue (bucket === 'overdue') */
  overdueDays?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(d: Date): Date {
  const r = new Date(d);
  r.setHours(0, 0, 0, 0);
  return r;
}

function hasExplicitTime(d: Date): boolean {
  return d.getHours() !== 0 || d.getMinutes() !== 0;
}

const timeFmt = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateFmt = (d: Date) => d.toLocaleDateString([], { day: 'numeric', month: 'short' });

export function dueInfo(dueAt: string | Date | null | undefined, t: (k: string, o?: any) => string, now = new Date()): DueInfo {
  if (!dueAt) return { bucket: 'none', label: t('no_due') };
  const due = new Date(dueAt);
  const todayStart = startOfDay(now);
  const dueDayStart = startOfDay(due);
  const dayDiff = Math.round((dueDayStart.getTime() - todayStart.getTime()) / DAY_MS);

  // Overdue: the due moment has passed. Same-day tasks with an explicit time
  // count once the time passes; date-only tasks count from the next day.
  const missed = hasExplicitTime(due) ? due.getTime() < now.getTime() : dayDiff < 0;
  if (missed && dayDiff <= 0) {
    const overdueDays = Math.max(0, -dayDiff);
    return {
      bucket: 'overdue',
      overdueDays,
      label: overdueDays === 0
        ? t('overdue_today', { time: timeFmt(due) })
        : t('overdue_by', { count: overdueDays }),
    };
  }

  if (dayDiff === 0) {
    return { bucket: 'today', label: hasExplicitTime(due) ? t('due_today_at', { time: timeFmt(due) }) : t('due_today_label') };
  }
  if (dayDiff === 1) {
    return { bucket: 'future', label: hasExplicitTime(due) ? `${t('due_tomorrow_label')}, ${timeFmt(due)}` : t('due_tomorrow_label') };
  }
  return { bucket: 'future', label: hasExplicitTime(due) ? `${dateFmt(due)}, ${timeFmt(due)}` : dateFmt(due) };
}

// ---- Period filter for «Запланировано» ---------------------------------------

export function periodEnd(period: PlannedPeriod, customDate: string | null, now = new Date()): Date | null {
  const todayStart = startOfDay(now);
  switch (period) {
    case 'tomorrow': return new Date(todayStart.getTime() + 2 * DAY_MS);
    case '24h': return new Date(now.getTime() + DAY_MS);
    case '3d': return new Date(todayStart.getTime() + 4 * DAY_MS);
    case '7d': return new Date(todayStart.getTime() + 8 * DAY_MS);
    case 'week': {
      const dow = (now.getDay() + 6) % 7; // Monday = 0
      return new Date(todayStart.getTime() + (7 - dow) * DAY_MS);
    }
    case 'next_week': {
      const dow = (now.getDay() + 6) % 7;
      return new Date(todayStart.getTime() + (14 - dow) * DAY_MS);
    }
    case 'date': {
      if (!customDate) return null;
      const d = new Date(customDate);
      if (isNaN(d.getTime())) return null;
      return new Date(startOfDay(d).getTime() + DAY_MS);
    }
    default: return null; // 'all'
  }
}

export function periodLabelKey(period: PlannedPeriod): string {
  return {
    tomorrow: 'flt_tomorrow', '24h': 'flt_24h', '3d': 'flt_3d', '7d': 'flt_7d',
    week: 'flt_week', next_week: 'flt_next_week', all: 'flt_all', date: 'flt_date',
  }[period];
}

// ---- Sorting -----------------------------------------------------------------

const dueTime = (task: any) => (task.dueAt ? new Date(task.dueAt).getTime() : Number.MAX_SAFE_INTEGER);

/** «Сегодня»: срочные → ближайшее время → без точного времени. */
export function sortToday(a: any, b: any): number {
  const urgent = (x: any) => (x.priority <= 2 ? 0 : 1);
  if (urgent(a) !== urgent(b)) return urgent(a) - urgent(b);
  return dueTime(a) - dueTime(b);
}

/** «Запланировано»: ближайшая дата → время → приоритет. Без срока — в конец. */
export function sortPlanned(a: any, b: any): number {
  const d = dueTime(a) - dueTime(b);
  if (d !== 0) return d;
  return a.priority - b.priority;
}

/** «В работе»: просроченные → ближайший срок → без срока. */
export function sortInProgress(a: any, b: any, t: (k: string) => string): number {
  const over = (x: any) => (dueInfo(x.dueAt, t as any).bucket === 'overdue' ? 0 : 1);
  if (over(a) !== over(b)) return over(a) - over(b);
  return dueTime(a) - dueTime(b);
}

/** «Просрочено»: самые старые долги сверху. */
export function sortOverdue(a: any, b: any): number {
  return dueTime(a) - dueTime(b);
}

/** «Завершено»: свежезавершённые сверху. */
export function sortDone(a: any, b: any): number {
  const ts = (x: any) => new Date(x.completedAt || x.updatedAt || 0).getTime();
  return ts(b) - ts(a);
}

// ---- Smart column assembly -----------------------------------------------------

export interface SmartColumn {
  id: string;                 // physical column id or 'v-today' / 'v-overdue'
  kind: 'overdue' | 'today' | 'planned' | 'physical' | 'done';
  physicalId: string | null;  // where drops/creates land (null = not droppable)
  name: string;
  tasks: any[];
  emptyTextKey: string;
  /** for kind === 'planned': how many future tasks are hidden by the filter */
  hiddenByFilter?: number;
}

/**
 * Build display columns from physical ones:
 *  Просрочено (virtual) → Сегодня (virtual) → Запланировано (filtered) →
 *  остальные не-done колонки (В работе и пользовательские) → Завершено.
 * Tasks due today (or overdue) that sit in the planned column are lifted into
 * the virtual columns; tasks the user already started stay «В работе».
 */
export function buildSmartColumns(
  columns: any[],
  tasks: any[],
  period: PlannedPeriod,
  customDate: string | null,
  t: (k: string, o?: any) => string,
  now = new Date()
): SmartColumn[] {
  const doneCols = columns.filter((c) => c.isDone);
  const doneIds = new Set(doneCols.map((c) => c.id));
  const plannedCol =
    columns.find((c) => !c.isDone && /заплан|todo|план|backlog/i.test(c.name)) ||
    columns.find((c) => !c.isDone) || null;
  const otherCols = columns.filter((c) => !c.isDone && c.id !== plannedCol?.id);

  const info = (task: any) => dueInfo(task.dueAt, t, now);

  const plannedTasks = tasks.filter((task) => task.columnId === plannedCol?.id);
  const overdueTasks = plannedTasks.filter((task) => info(task).bucket === 'overdue').sort(sortOverdue);
  const todayTasks = plannedTasks.filter((task) => info(task).bucket === 'today').sort(sortToday);

  const futureOrNone = plannedTasks.filter((task) => {
    const b = info(task).bucket;
    return b === 'future' || b === 'none';
  });
  const end = periodEnd(period, customDate, now);
  const filteredPlanned = (end
    ? futureOrNone.filter((task) => !task.dueAt || new Date(task.dueAt) < end)
    : futureOrNone
  ).sort(sortPlanned);

  const result: SmartColumn[] = [];
  if (overdueTasks.length > 0) {
    result.push({
      id: 'v-overdue', kind: 'overdue', physicalId: null,
      name: t('col_overdue'), tasks: overdueTasks, emptyTextKey: '',
    });
  }
  result.push({
    id: 'v-today', kind: 'today', physicalId: plannedCol?.id ?? null,
    name: t('col_today'), tasks: todayTasks, emptyTextKey: 'empty_today',
  });
  if (plannedCol) {
    result.push({
      id: plannedCol.id, kind: 'planned', physicalId: plannedCol.id,
      name: plannedCol.name, tasks: filteredPlanned, emptyTextKey: 'empty_planned',
      hiddenByFilter: futureOrNone.length - filteredPlanned.length,
    });
  }
  for (const col of otherCols) {
    result.push({
      id: col.id, kind: 'physical', physicalId: col.id,
      name: col.name,
      tasks: tasks.filter((task) => task.columnId === col.id).sort((a, b) => sortInProgress(a, b, t as any)),
      emptyTextKey: 'empty_inprogress',
    });
  }
  for (const col of doneCols) {
    result.push({
      id: col.id, kind: 'done', physicalId: col.id,
      name: col.name,
      tasks: tasks.filter((task) => task.columnId === col.id).sort(sortDone),
      emptyTextKey: 'empty_done',
    });
  }

  // Tasks in columns we didn't classify (deleted cols etc.) are not lost —
  // they stay reachable through the list view; the board shows known columns.
  void doneIds;
  return result;
}
