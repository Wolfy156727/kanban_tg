import { Task, User, Column } from '@prisma/client';

export function renderTaskCardText(task: Task & { assignee?: User | null, column?: Column | null }) {
  const priorityMap: Record<number, string> = {
    1: '🔴 P1',
    2: '🟠 P2',
    3: '🟡 P3',
    4: '⚪ P4',
  };

  const status = task.column?.name || 'Unknown';
  const priority = priorityMap[task.priority] || priorityMap[4];
  const assignee = task.assignee?.username ? `@${task.assignee.username}` : '(нет)';
  const deadline = task.dueAt ? task.dueAt.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'без дедлайна';

  return [
    `[${task.id.slice(0, 4)}] ${task.title}`,
    `${status} | ${priority}`,
    `👤 Ответственный: ${assignee}`,
    `🕒 Дедлайн: ${deadline}`,
    `🔗 Контекст: (сообщение)`, // In real app, provide link
    `🏷 Метки: (нет)`
  ].join('\n');
}

export function getTaskCardButtons(taskId: string, version: number) {
  return {
    inline_keyboard: [
      [
        { text: '✅ Готово', callback_data: `a=sd;t=${taskId};v=${version}` },
        { text: '🔄 В работу', callback_data: `a=si;t=${taskId};v=${version}` },
        { text: '🕒 Дедлайн', callback_data: `a=dd;t=${taskId}` },
        { text: '⋯ Ещё', callback_data: `a=more;t=${taskId}` }
      ],
      [
        { text: '👤 Назначить', callback_data: `a=ad;t=${taskId}` },
        { text: '💬 Коммент', callback_data: `a=cm;t=${taskId}` },
        { text: '🧩 Канбан', callback_data: `a=kb;t=${taskId}` },
        { text: '🔗 Кросс-чат', callback_data: `a=xc;t=${taskId}` }
      ]
    ]
  };
}
