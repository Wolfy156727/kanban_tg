import prisma from '../utils/prisma';
import { escapeHtml } from '../utils/renderTaskCard';
import { formatTimeInTz, todayRange } from '../utils/tz';

export interface TodayPlanResult {
  text: string; // HTML body: overdue -> timed -> untimed sections
  counts: { total: number; overdue: number; timed: number; untimed: number };
}

/**
 * The "план на сегодня" body shared by /today and the morning digest:
 * overdue first, then today's tasks ordered by time, then in-progress
 * tasks without any time. Returns null when there is nothing to show.
 */
export async function buildTodayPlan(userId: bigint, tz: string): Promise<TodayPlanResult | null> {
  const { start, end } = todayRange(tz);

  const [todayTasks, overdueTasks, untimedTasks] = await Promise.all([
    prisma.task.findMany({
      where: {
        assigneeUserId: userId,
        isDeleted: false, isArchived: false,
        column: { isDone: false },
        OR: [
          { dueAt: { gte: start, lte: end } },
          { reminderAt: { gte: start, lte: end } },
        ],
      },
      include: { column: true },
    }),
    prisma.task.findMany({
      where: {
        assigneeUserId: userId,
        isDeleted: false, isArchived: false,
        column: { isDone: false },
        dueAt: { lt: start },
      },
      orderBy: { dueAt: 'asc' },
      take: 10,
    }),
    prisma.task.findMany({
      where: {
        assigneeUserId: userId,
        isDeleted: false, isArchived: false,
        column: { isDone: false, name: { contains: 'работ', mode: 'insensitive' } },
        dueAt: null,
        reminderAt: null,
      },
      orderBy: { createdAt: 'asc' },
      take: 5,
    }),
  ]);

  const total = todayTasks.length + overdueTasks.length + untimedTasks.length;
  if (total === 0) return null;

  const timeOf = (t: any) => t.dueAt || t.reminderAt;
  (todayTasks as any[]).sort((a, b) => new Date(timeOf(a)).getTime() - new Date(timeOf(b)).getTime());

  const sections: string[] = [];
  if (overdueTasks.length > 0) {
    sections.push(
      '🔥 <b>Просрочено:</b>\n' +
      overdueTasks
        .map((t: any) => `• <b>${escapeHtml(t.title)}</b> — было ${t.dueAt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: tz })}`)
        .join('\n')
    );
  }
  if (todayTasks.length > 0) {
    sections.push(
      (todayTasks as any[]).map((t) => `⏰ ${formatTimeInTz(timeOf(t), tz)} — <b>${escapeHtml(t.title)}</b>`).join('\n')
    );
  }
  if (untimedTasks.length > 0) {
    sections.push(
      '📌 <b>Без точного времени:</b>\n' +
      untimedTasks.map((t: any) => `• ${escapeHtml(t.title)}`).join('\n')
    );
  }

  return {
    text: sections.join('\n\n'),
    counts: { total, overdue: overdueTasks.length, timed: todayTasks.length, untimed: untimedTasks.length },
  };
}
