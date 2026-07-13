import { describe, it, expect } from 'vitest';
import { AgentResultSchema } from '../services/MistralService';

describe('AgentResultSchema', () => {
  it('parses a full task payload', () => {
    const parsed = AgentResultSchema.parse({
      is_task: true,
      task_title: 'Позвонить Ивану',
      task_description: 'Обсудить смету',
      task_type: 'личная задача',
      author_telegram_id: 827661412, // number is coerced to string
      assignee_name: null,
      due_datetime: '2026-07-15 10:00',
      reminder_datetime: null,
      notify_assignee: true,
      notify_author: false,
      priority: 'высокая',
      status: 'Новая',
      source: 'Telegram voice message',
      original_text: 'позвонить ивану завтра в десять',
      detected_entities: { people: ['Иван'], phones: [] },
      target_column: 'Маркетинг',
      missing_fields: [],
      clarification_question: null,
    });
    expect(parsed.is_task).toBe(true);
    expect(parsed.author_telegram_id).toBe('827661412');
    expect(parsed.target_column).toBe('Маркетинг');
    expect(parsed.detected_entities?.people).toEqual(['Иван']);
    // partial entities fill with empty arrays
    expect(parsed.detected_entities?.companies).toEqual([]);
  });

  it('parses a not-a-task payload', () => {
    const parsed = AgentResultSchema.parse({
      is_task: false,
      reason: 'Это приветствие',
      original_text: 'привет',
    });
    expect(parsed.is_task).toBe(false);
    expect(parsed.task_title ?? null).toBeNull();
  });

  it('tolerates missing optional fields', () => {
    const parsed = AgentResultSchema.parse({ is_task: true, task_title: 'X' });
    expect(parsed.target_column ?? null).toBeNull();
    expect(parsed.missing_fields ?? []).toEqual([]);
  });

  it('rejects a payload without is_task', () => {
    expect(() => AgentResultSchema.parse({ task_title: 'X' })).toThrow();
  });
});
