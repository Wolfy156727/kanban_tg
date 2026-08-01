import { Task, User, Column } from '@prisma/client';

type RenderableTask = Task & { assignee?: User | null; author?: User | null; column?: Column | null };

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

/** "26 июл, 12:00" — human date for card bodies. */
function fmtLong(date: Date, tz?: string): string {
  return new Date(date).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: tz || process.env.BOT_TZ || 'Asia/Yekaterinburg',
  }).replace(' г.,', ',');
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Task card body (HTML — send with parse_mode: 'HTML').
 * Kept deliberately quiet: bold title, one italic meta line, dates, and the
 * voice transcript folded into an expandable quote.
 */
export function renderTaskCardText(task: RenderableTask, tz?: string) {
  const lines: string[] = [];

  lines.push(`<b>${escapeHtml(task.title)}</b>`);

  const meta: string[] = [];
  const statusIcon = task.column?.isDone ? '✅' : '📌';
  meta.push(`${statusIcon} ${escapeHtml(task.column?.name || '—')}`);
  if (task.priority === 1) meta.push('🔴 срочно');
  else if (task.priority === 2) meta.push('🟠 высокий приоритет');
  lines.push(`<i>${meta.join('  ·  ')}</i>`);

  const when: string[] = [];
  if (task.dueAt) when.push(`🗓 Дедлайн: ${fmtLong(task.dueAt, tz)}`);
  if (task.reminderAt) when.push(`🔔 Напомню: ${fmtLong(task.reminderAt, tz)}`);
  if (when.length) lines.push('', when.join('\n'));

  // The assignee is worth a line only when the task is delegated to someone else.
  if (task.assigneeUserId && task.authorUserId && task.assigneeUserId !== task.authorUserId) {
    const assignee = task.assignee?.username
      ? `@${escapeHtml(task.assignee.username)}`
      : escapeHtml(task.assignee?.firstName || '');
    if (assignee) lines.push(`👤 ${assignee}`);
  }

  if (task.description) {
    const desc = task.description.length > 300 ? task.description.slice(0, 297) + '…' : task.description;
    lines.push('', escapeHtml(desc));
  }

  if (task.source === 'telegram_voice' && task.transcript) {
    const t = task.transcript.length > 500 ? task.transcript.slice(0, 497) + '…' : task.transcript;
    lines.push('', `<blockquote expandable>🎙 ${escapeHtml(t)}</blockquote>`);
  }

  return lines.join('\n');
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
  // Personal-task actions (no assignee while we test on personal tasks).
  return {
    inline_keyboard: [
      [
        { text: '✅ Готово', callback_data: `a=sd;t=${taskId};v=${version}` },
        { text: '📅 На завтра', callback_data: `a=tm;t=${taskId}` },
      ],
      [
        { text: '🗓 На сегодня', callback_data: `a=si;t=${taskId};v=${version}` },
        { text: '⏰ Отложить', callback_data: `a=sn;t=${taskId}` },
      ],
    ],
  };
}

/**
 * Action buttons for voice-created task cards (§8/§9 of the spec).
 */
export function getVoiceTaskCardButtons(taskId: string, version: number) {
  // Two quiet rows. Comments/edits go through replying to the card, so the
  // old "Уточнить" button is gone.
  const rows: any[] = [
    [
      { text: '✅ Выполнено', callback_data: `a=sd;t=${taskId};v=${version}` },
      { text: '📅 На завтра', callback_data: `a=tm;t=${taskId}` },
    ],
    [
      { text: '🗓 На сегодня', callback_data: `a=si;t=${taskId};v=${version}` },
      { text: '⏰ Отложить', callback_data: `a=sn;t=${taskId}` },
    ],
  ];

  const miniApp = process.env.MINI_APP_URL || '';
  const secondRow: any[] = [];
  if (miniApp) {
    // web_app (not url) so it opens as a Telegram Mini App with initData —
    // a plain url would open in a browser without Telegram auth context.
    secondRow.push({ text: '🧩 Доска', web_app: { url: miniApp } });
  }
  secondRow.push({ text: '✖️ Отменить', callback_data: `a=cnl;t=${taskId}` });
  rows.push(secondRow);

  return { inline_keyboard: rows };
}
