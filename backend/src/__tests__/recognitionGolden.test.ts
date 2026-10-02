import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { heuristicAnalyzeTask } from '../services/heuristicTask';

const TZ = 'Asia/Yekaterinburg';

type Case = {
  id: string;
  text: string;
  now: string;
  expect: {
    title?: string;
    titleContains?: string[];
    titleNotContains?: string[];
    due?: string | null;
    reminder?: string | null;
  };
};

const cases: Case[] = JSON.parse(
  readFileSync(resolve(__dirname, '../../testdata/recognition_golden.json'), 'utf8'),
);

describe('recognition golden corpus', () => {
  for (const c of cases) {
    it(c.id, () => {
      const agent = heuristicAnalyzeTask({
        transcribedText: c.text,
        telegramUserId: '827661412',
        userName: 'Антон',
        tz: TZ,
        now: new Date(c.now),
      });
      expect(agent.is_task).toBe(true);
      const title = agent.task_title || '';
      if (c.expect.title != null) expect(title).toBe(c.expect.title);
      for (const part of c.expect.titleContains || []) {
        expect(title.toLowerCase()).toContain(part.toLowerCase());
      }
      for (const part of c.expect.titleNotContains || []) {
        expect(title.toLowerCase()).not.toContain(part.toLowerCase());
      }
      if ('due' in c.expect) expect(agent.due_datetime ?? null).toBe(c.expect.due ?? null);
      if ('reminder' in c.expect) expect(agent.reminder_datetime ?? null).toBe(c.expect.reminder ?? null);
    });
  }
});
