import { describe, it, expect } from 'vitest';
import { parseDurationToMs, humanizeMs } from '../utils/duration';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('parseDurationToMs', () => {
  it('parses digits with units', () => {
    expect(parseDurationToMs('20 минут')).toBe(20 * MIN);
    expect(parseDurationToMs('через 2 часа')).toBe(2 * HOUR);
    expect(parseDurationToMs('1 день')).toBe(DAY);
    expect(parseDurationToMs('3 недели')).toBe(3 * 7 * DAY);
  });

  it('parses word numbers', () => {
    expect(parseDurationToMs('два дня')).toBe(2 * DAY);
    expect(parseDurationToMs('полтора часа')).toBe(1.5 * HOUR);
    expect(parseDurationToMs('пару часов')).toBe(2 * HOUR);
    expect(parseDurationToMs('через два с половиной часа')).toBe(2.5 * HOUR);
  });

  it('handles полчаса and fractions', () => {
    expect(parseDurationToMs('полчаса')).toBe(30 * MIN);
    expect(parseDurationToMs('1.5 часа')).toBe(1.5 * HOUR);
    expect(parseDurationToMs('1,5 часа')).toBe(1.5 * HOUR);
  });

  it('bare units default to one', () => {
    expect(parseDurationToMs('час')).toBe(HOUR);
    expect(parseDurationToMs('день')).toBe(DAY);
  });

  it('bare number means minutes', () => {
    expect(parseDurationToMs('45')).toBe(45 * MIN);
  });

  it('rejects nonsense', () => {
    expect(parseDurationToMs('')).toBeNull();
    expect(parseDurationToMs('привет')).toBeNull();
    expect(parseDurationToMs('минут')).toBeNull();
  });
});

describe('humanizeMs', () => {
  it('picks the right unit and plural', () => {
    expect(humanizeMs(20 * MIN)).toBe('20 минут');
    expect(humanizeMs(1 * MIN)).toBe('1 минуту');
    expect(humanizeMs(2 * HOUR)).toBe('2 часа');
    expect(humanizeMs(5 * HOUR)).toBe('5 часов');
    expect(humanizeMs(DAY)).toBe('1 день');
    expect(humanizeMs(3 * DAY)).toBe('3 дня');
  });
});
