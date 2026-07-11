import { Task, User, Column } from '@prisma/client';

type RenderableTask = Task & { assignee?: User | null; author?: User | null; column?: Column | null };

const priorityMap: Record<number, string> = {
  1: '🔴 P1',
  2: '🟠 P2',
  3: '🟡 P3',
  4: '⚪ P4',
};

function fmt(date?: Date | null, tz?: string): string {
  if (!date) return '';
  // Server runs in UTC; render in the recipient's timezone.
  return new Date(date).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: tz || process.env.BOT_TZ || 'Asia/Yekaterinburg',
  });
}

export function renderTaskCardText(task: RenderableTask, tz?: string) {
  const status = task.column?.name || 'Unknown';
  const priority = priorityMap[task.priority] || priorityMap[4];
  const assignee = task.assignee?.username
    ? `@${task.assignee.username}`
    : task.assignee?.firstName || '(нет)';
  const deadline = task.dueAt ? fmt(task.dueAt, tz) : 'без дедлайна';

  const lines = [
    `[${task.id.slice(0, 4)}] ${task.title}`,
    `${status} | ${priority}`,
    `👤 Ответственный: ${assignee}`,
    `🕒 Дедлайн: ${deadline}`,
  ];

  if (task.reminderAt) {
    lines.push(`🔔 Напоминание: ${fmt(task.reminderAt, tz)}`);
  }

  if (task.description) {
    const desc = task.description.length > 200 ? task.description.slice(0, 197) + '…' : task.description;
    lines.push(`📝 ${desc}`);
  }

  if (task.source === 'telegram_voice') {
    lines.push(`📲 Источник: Telegram-бот / голосовое сообщение`);
    if (task.transcript) {
      const t = task.transcript.length > 180 ? task.transcript.slice(0, 177) + '…' : task.transcript;
      lines.push(`🎙 Расшифровка: «${t}»`);
    }
  }

  return lines.join('\n');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Compact reminder body (HTML): just the task in bold + deadline + description.
 * No id / assignee / source / transcript — used for reminder & overdue pushes.
 * Send with parse_mode: 'HTML'.
 */
export function renderReminderText(task: RenderableTask, tz?: string): string {
  const lines: string[] = [`<b>${escapeHtml(task.title)}</b>`];
  if (task.dueAt) lines.push(`🕒 Дедлайн: ${fmt(task.dueAt, tz)}`);
  if (task.description) {
    const d = task.description.length > 200 ? task.description.slice(0, 197) + '…' : task.description;
    lines.push(`📝 ${escapeHtml(d)}`);
  }
  return lines.join('\n');
}

export function getTaskCardButtons(taskId: string, version: number) {
  return {
    inline_keyboard: [
      [
        { text: '✅ Готово', callback_data: `a=sd;t=${taskId};v=${version}` },
        { text: '🔄 В работу', callback_data: `a=si;t=${taskId};v=${version}` },
        { text: '🕒 Дедлайн', callback_data: `a=dd;t=${taskId}` },
        { text: '⋯ Ещё', callback_data: `a=more;t=${taskId}` },
      ],
      [
        { text: '👤 Назначить', callback_data: `a=ad;t=${taskId}` },
        { text: '💬 Коммент', callback_data: `a=cm;t=${taskId}` },
        { text: '🧩 Канбан', callback_data: `a=kb;t=${taskId}` },
        { text: '🔗 Кросс-чат', callback_data: `a=xc;t=${taskId}` },
      ],
    ],
  };
}

/**
 * Action buttons for voice-created task cards (§8/§9 of the spec).
 */
export function getVoiceTaskCardButtons(taskId: string, version: number) {
  const rows: any[] = [
    [
      { text: '✅ Выполнено', callback_data: `a=sd;t=${taskId};v=${version}` },
      { text: '⏰ Отложить', callback_data: `a=sn;t=${taskId}` },
      { text: '❌ Отменить', callback_data: `a=cnl;t=${taskId}` },
    ],
  ];

  const miniApp = process.env.MINI_APP_URL || '';
  if (miniApp) {
    // web_app (not url) so it opens as a Telegram Mini App with initData —
    // a plain url would open in a browser without Telegram auth context.
    rows.push([{ text: '🧩 Открыть в канбан-доске', web_app: { url: miniApp } }]);
  }

  return { inline_keyboard: rows };
}
