import { describe, it, expect } from 'vitest';
import { heuristicAnalyzeTask, heuristicAnalyzeTaskUpdate } from '../services/heuristicTask';

const TZ = 'Asia/Yekaterinburg';
const NOW = new Date('2026-09-04T16:31:00+05:00');

function parse(text: string) {
  return heuristicAnalyzeTask({
    transcribedText: text,
    telegramUserId: '827661412',
    userName: 'Антон',
    tz: TZ,
    now: NOW,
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
    expect(agent.due_datetime).toBe('2026-09-21 12:00');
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
});
