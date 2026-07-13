import { describe, it, expect } from 'vitest';
import { dueInfo, buildSmartColumns, periodEnd } from './taskTime';

// Fixed "now": Wednesday 2026-07-15, 12:00 local time.
const NOW = new Date(2026, 6, 15, 12, 0, 0);
const t = (k: string, o?: any) => (o?.count !== undefined ? `${k}:${o.count}` : k);

const at = (dayOffset: number, hours = 0, minutes = 0) => {
  const d = new Date(2026, 6, 15 + dayOffset, hours, minutes, 0);
  return d.toISOString();
};

describe('dueInfo buckets', () => {
  it('no due date', () => {
    expect(dueInfo(null, t, NOW).bucket).toBe('none');
  });

  it('today with a future time', () => {
    expect(dueInfo(at(0, 18, 0), t, NOW).bucket).toBe('today');
  });

  it('today with a passed time is overdue (0 days)', () => {
    const info = dueInfo(at(0, 9, 0), t, NOW);
    expect(info.bucket).toBe('overdue');
    expect(info.overdueDays).toBe(0);
  });

  it('date-only today is NOT overdue until tomorrow', () => {
    expect(dueInfo(at(0, 0, 0), t, NOW).bucket).toBe('today');
  });

  it('yesterday is overdue by 1 day', () => {
    const info = dueInfo(at(-1, 15, 0), t, NOW);
    expect(info.bucket).toBe('overdue');
    expect(info.overdueDays).toBe(1);
  });

  it('tomorrow and beyond are future', () => {
    expect(dueInfo(at(1, 10, 0), t, NOW).bucket).toBe('future');
    expect(dueInfo(at(5), t, NOW).bucket).toBe('future');
  });
});

describe('buildSmartColumns', () => {
  const columns = [
    { id: 'p', name: 'Запланировано', isDone: false },
    { id: 'd', name: 'Завершено', isDone: true },
  ];
  const tasks = [
    { id: 't-over', columnId: 'p', title: 'долг', priority: 3, dueAt: at(-2, 10, 0) },
    { id: 't-today', columnId: 'p', title: 'сегодня', priority: 3, dueAt: at(0, 18, 0) },
    { id: 't-3d', columnId: 'p', title: 'через 3 дня', priority: 3, dueAt: at(3, 10, 0) },
    { id: 't-none', columnId: 'p', title: 'без срока', priority: 3, dueAt: null },
    { id: 't-done', columnId: 'd', title: 'готово', priority: 3, dueAt: null },
  ];

  it('lifts overdue and today tasks out of Запланировано', () => {
    const cols = buildSmartColumns(columns, tasks, 'all', null, t, NOW);
    const kinds = cols.map((c) => c.kind);
    expect(kinds).toEqual(['overdue', 'today', 'planned', 'done']);

    expect(cols[0].tasks.map((x: any) => x.id)).toEqual(['t-over']);
    expect(cols[1].tasks.map((x: any) => x.id)).toEqual(['t-today']);
    expect(cols[2].tasks.map((x: any) => x.id)).toEqual(['t-3d', 't-none']);
    expect(cols[3].tasks.map((x: any) => x.id)).toEqual(['t-done']);
  });

  it('period filter hides far-future tasks and reports the hidden count', () => {
    const cols = buildSmartColumns(columns, tasks, 'tomorrow', null, t, NOW);
    const planned = cols.find((c) => c.kind === 'planned')!;
    // t-3d hidden, t-none (no date) always visible
    expect(planned.tasks.map((x: any) => x.id)).toEqual(['t-none']);
    expect(planned.hiddenByFilter).toBe(1);
  });

  it('omits the overdue column when there are no overdue tasks', () => {
    const cols = buildSmartColumns(columns, tasks.filter((x) => x.id !== 't-over'), 'all', null, t, NOW);
    expect(cols.map((c) => c.kind)).toEqual(['today', 'planned', 'done']);
  });

  it('drops/creates land in the planned column via the virtual today column', () => {
    const cols = buildSmartColumns(columns, tasks, 'all', null, t, NOW);
    const today = cols.find((c) => c.kind === 'today')!;
    expect(today.physicalId).toBe('p');
  });
});

describe('periodEnd', () => {
  it('24h horizon is exactly one day away', () => {
    const end = periodEnd('24h', null, NOW)!;
    expect(end.getTime() - NOW.getTime()).toBe(24 * 3600_000);
  });

  it('week ends on Monday 00:00', () => {
    const end = periodEnd('week', null, NOW)!; // NOW is Wednesday
    expect(end.getDay()).toBe(1);
  });
});
