import { describe, it, expect } from 'vitest';
import {
  heuristicAnalyzeTask,
  heuristicAnalyzeTaskUpdate,
  parseSchedule,
  refineAgentSchedule,
} from '../services/heuristicTask';
import type { AgentResult } from '../services/MistralService';

const TZ = 'Asia/Yekaterinburg';
const NOW = new Date('2026-09-04T16:31:00+05:00');
const SUNDAY = new Date('2026-09-27T11:00:00+05:00');

function parse(text: string, now = NOW) {
  return heuristicAnalyzeTask({
    transcribedText: text,
    telegramUserId: '827661412',
    userName: 'Антон',
    tz: TZ,
    now,
  });
}

describe('heuristicAnalyzeTask', () => {
  it('creates a task from «Напомни починить бот канбан»', () => {
    const agent = parse('Напомни починить бот канбан');
    expect(agent.is_task).toBe(true);
    expect(agent.task_title).toBe('Починить бот канбан');
    expect(agent.task_type).toBe('напоминание');
    expect(agent.due_datetime ?? null).toBeNull();
    expect(agent.assignee_telegram_id).toBe('827661412');
    expect(agent.clarification_question ?? null).toBeNull();
  });

  it('rejects small talk', () => {
    const agent = parse('привет');
    expect(agent.is_task).toBe(false);
  });

  it('parses this evening at 19:00', () => {
    const agent = parse('Напомни мне сегодня в 7 часов вечера вайп-кодить анализ акций');
    expect(agent.is_task).toBe(true);
    expect(agent.due_datetime).toBe('2026-09-04 19:00');
    expect(agent.reminder_datetime).toBe('2026-09-04 19:00');
    expect(agent.task_title?.toLowerCase()).toContain('вайп-кодить');
  });

  it('parses tomorrow morning', () => {
    const agent = parse('завтра в 10 позвонить Ивану');
    expect(agent.due_datetime).toBe('2026-09-05 10:00');
    expect(agent.task_title?.toLowerCase()).toContain('позвонить');
  });

  it('parses a named calendar date', () => {
    const agent = parse('Создай задачу мне на 21 сентября. Профвизит 12.00 по Москве.');
    expect(agent.due_datetime).toBe('2026-09-21 14:00');
  });

  it('does not copy deadline into reminder unless asked', () => {
    const agent = parse('завтра в 10 позвонить Ивану');
    expect(agent.reminder_datetime ?? null).toBeNull();
  });
});

describe('user-reported recognition failures', () => {
  it('strips leading «что» — Концерт Мокина', () => {
    const agent = parse('напомни, что 15 октября концерт Мокина', SUNDAY);
    expect(agent.task_title).toBe('Концерт Мокина');
    expect(agent.due_datetime).toBe('2026-10-15 09:00');
    expect(agent.reminder_datetime).toBe('2026-10-15 09:00');
  });

  it('overrides a bad LLM title that starts with «Что»', () => {
    const text = 'напомни, что 15 октября концерт Мокина';
    const bad: AgentResult = {
      is_task: true,
      task_title: 'Что концерт Мокина',
      due_datetime: '2026-10-15 09:00',
      reminder_datetime: '2026-10-15 09:00',
      original_text: text,
    };
    const fixed = refineAgentSchedule(bad, text, TZ, SUNDAY);
    expect(fixed.task_title).toBe('Концерт Мокина');
  });

  it('«напомнить за час на 10 утра» keeps 09:00 and a clean title', () => {
    const agent = parse(
      'Создай задачу мне на понедельник напомнить за час на 10 утра созвониться с заводом по нержавейке.',
      SUNDAY,
    );
    expect(agent.due_datetime).toBe('2026-09-28 10:00');
    expect(agent.reminder_datetime).toBe('2026-09-28 09:00');
    expect(agent.task_title).toBe('Созвониться с заводом по нержавейке');
  });

  it('Monday 10am, remind an hour before, clean title', () => {
    const agent = parse(
      'Создай задачу мне на понедельник 10 утра. Напомнить за час. Созвониться с заводом по изготовлению нержавейки.',
      SUNDAY,
    );
    expect(agent.due_datetime).toBe('2026-09-28 10:00');
    expect(agent.reminder_datetime).toBe('2026-09-28 09:00');
    expect(agent.task_title).toBe('Созвониться с заводом по изготовлению нержавейки');
  });

  it('«час дня» is 13:00, not the 09:00 default', () => {
    const friday = new Date('2026-09-25T18:00:00+05:00');
    const agent = parse('Напомни, завтра в час дня оплатить парковку.', friday);
    expect(agent.due_datetime).toBe('2026-09-26 13:00');
    expect(agent.reminder_datetime).toBe('2026-09-26 13:00');
    expect(agent.task_title?.toLowerCase()).toContain('оплатить');
    expect(agent.task_title?.toLowerCase()).toContain('парковк');
    expect(agent.task_title?.toLowerCase()).not.toMatch(/завтра|час дня/);
  });

  it('keeps the action, not the aside, for «через 45 минут проверить духовку — там утка»', () => {
    const agent = parse('Через 45 минут проверить духовку — там утка.');
    expect(agent.task_title).toBe('Проверить духовку');
    expect(agent.task_title).not.toMatch(/утка|через/i);
    expect(agent.due_datetime).toBe('2026-09-04 17:16');
  });

  it('parses «в два часа дня»', () => {
    const agent = parse('завтра в два часа дня забрать заказ');
    expect(agent.due_datetime).toBe('2026-09-05 14:00');
  });

  it('parses remind 30 minutes before', () => {
    const agent = parse('встреча в 16:00, напомнить за 30 минут', SUNDAY);
    expect(agent.due_datetime).toBe('2026-09-27 16:00');
    expect(agent.reminder_datetime).toBe('2026-09-27 15:30');
  });

  it('parses a separate reminder clock', () => {
    const agent = parse('созвон завтра в 10 утра, напомни в 9');
    expect(agent.due_datetime).toBe('2026-09-05 10:00');
    expect(agent.reminder_datetime).toBe('2026-09-05 09:00');
  });

  it('parses quarter-to evening and a 15 minute reminder', () => {
    const agent = parse('Послезавтра в без четверти шесть вечера забрать ребёнка из кружка, напомнить за 15 минут.', SUNDAY);
    expect(agent.due_datetime).toBe('2026-09-29 17:45');
    expect(agent.reminder_datetime).toBe('2026-09-29 17:30');
    expect(agent.task_title?.toLowerCase()).toContain('забрать');
    expect(agent.task_title).not.toMatch(/ить|четверти/i);
  });

  it('puts «накануне в 21:00» on the previous evening', () => {
    const agent = parse('В следующую пятницу в 8:30 отвезти сына к ортодонту. Напомни вечером накануне в 21:00.', SUNDAY);
    expect(agent.due_datetime).toBe('2026-10-09 08:30');
    expect(agent.reminder_datetime).toBe('2026-10-08 21:00');
    expect(agent.task_title?.toLowerCase()).toContain('отвезти');
  });

  it('reads «первого октября в 00:30»', () => {
    const agent = parse('Первого октября в 00:30 выложить пост про акцию, напомнить за полчаса.', SUNDAY);
    expect(agent.due_datetime).toBe('2026-10-01 00:30');
    expect(agent.reminder_datetime).toBe('2026-10-01 00:00');
    expect(agent.task_title?.toLowerCase()).toContain('выложить');
  });

  it('subtracts «за три дня» from 20 октября', () => {
    const agent = parse('Сдача декларации 20 октября. Напомни за три дня, не в день дедлайна.', SUNDAY);
    expect(agent.due_datetime).toBe('2026-10-20 09:00');
    expect(agent.reminder_datetime).toBe('2026-10-17 09:00');
    expect(agent.task_title?.toLowerCase()).toContain('сдач');
  });

  it('treats after-lunch «в три» as 15:00', () => {
    const agent = parse('В пятницу после обеда, часов в три, съездить в МФЦ за выпиской ЕГРН.', SUNDAY);
    expect(agent.due_datetime).toBe('2026-10-02 15:00');
    expect(agent.task_title?.toLowerCase()).toContain('съездить');
  });

  it('converts 12:00 Moscow into Yekaterinburg', () => {
    const agent = parse('12.00 по Москве созвон с поставщиком — я в Екатеринбурге, поставь правильно.', SUNDAY);
    expect(agent.due_datetime).toBe('2026-09-27 14:00');
    expect(agent.task_title?.toLowerCase()).toContain('созвон');
  });

  it('uses the last calendar day of the month', () => {
    const agent = parse('В последний день месяца в 17:45 отправить акт сверки в бухгалтерию завода.', SUNDAY);
    expect(agent.due_datetime).toBe('2026-09-30 17:45');
    expect(agent.task_title?.toLowerCase()).toContain('акт');
  });

  it('does not invent a reminder when asked not to', () => {
    const agent = parse('На 7 ноября в 6 утра без напоминания — только дедлайн: очередь в паспортный стол.', SUNDAY);
    expect(agent.due_datetime).toBe('2026-11-07 06:00');
    expect(agent.reminder_datetime ?? null).toBeNull();
    expect(agent.task_title?.toLowerCase()).toContain('паспорт');
  });

  it('keeps «выключить паяльник» after «через 10 минут»', () => {
    const agent = parse('Сегодня через 10 минут выключить паяльник в мастерской.');
    expect(agent.task_title?.toLowerCase()).toContain('паяльник');
    expect(agent.due_datetime).toBe('2026-09-04 16:41');
  });
});

describe('refineAgentSchedule', () => {
  it('corrects an LLM that set 09:00 for «час дня» and copied the deadline', () => {
    const bad: AgentResult = {
      is_task: true,
      task_title: 'Напомни, завтра в час дня оплатить парковку.',
      due_datetime: '2026-09-26 09:00',
      reminder_datetime: '2026-09-26 09:00',
      original_text: 'Напомни, завтра в час дня оплатить парковку.',
    };
    const friday = new Date('2026-09-25T18:00:00+05:00');
    const fixed = refineAgentSchedule(bad, bad.original_text!, TZ, friday);
    expect(fixed.due_datetime).toBe('2026-09-26 13:00');
    expect(fixed.reminder_datetime).toBe('2026-09-26 13:00');
    expect(fixed.task_title?.toLowerCase()).toContain('оплатить парковк');
  });

  it('forces «напомнить за час» even if the model copied 10:00', () => {
    const text =
      'Создай задачу мне на понедельник 10 утра. Напомнить за час. Созвониться с заводом по изготовлению нержавейки.';
    const bad: AgentResult = {
      is_task: true,
      task_title: text,
      due_datetime: '2026-09-28 10:00',
      reminder_datetime: '2026-09-28 10:00',
      original_text: text,
    };
    const fixed = refineAgentSchedule(bad, text, TZ, SUNDAY);
    expect(fixed.due_datetime).toBe('2026-09-28 10:00');
    expect(fixed.reminder_datetime).toBe('2026-09-28 09:00');
    expect(fixed.task_title?.toLowerCase()).toMatch(/созвониться/);
  });
});

describe('parseSchedule', () => {
  it('does not treat «за час» as 13:00', () => {
    const parsed = parseSchedule('напомнить за час позвонить', TZ, NOW);
    expect(parsed.due ?? null).toBeNull();
    expect(parsed.reminder ?? null).toBeNull();
  });
});

describe('heuristicAnalyzeTaskUpdate', () => {
  it('moves a card to tomorrow 10:00', () => {
    const upd = heuristicAnalyzeTaskUpdate('перенеси на завтра в 10', TZ, NOW);
    expect(upd.understood).toBe(true);
    expect(upd.due_datetime).toBe('2026-09-05 10:00');
  });

  it('marks a task done', () => {
    const upd = heuristicAnalyzeTaskUpdate('готово', TZ, NOW);
    expect(upd.understood).toBe(true);
    expect(upd.mark_done).toBe(true);
  });

  it('understands «напомни за час» against an existing due time in the phrase', () => {
    const upd = heuristicAnalyzeTaskUpdate('на понедельник в 10 утра, напомнить за час', TZ, SUNDAY);
    expect(upd.understood).toBe(true);
    expect(upd.due_datetime).toBe('2026-09-28 10:00');
    expect(upd.reminder_datetime).toBe('2026-09-28 09:00');
  });
});
