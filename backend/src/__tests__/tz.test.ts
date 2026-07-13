import { describe, it, expect } from 'vitest';
import { offsetString, parseLocalDateTime, resolveTzInput, todayRange, isValidTimeZone } from '../utils/tz';

describe('offsetString', () => {
  it('returns fixed offsets for no-DST zones', () => {
    expect(offsetString('Europe/Moscow')).toBe('+03:00');
    expect(offsetString('Asia/Yekaterinburg')).toBe('+05:00');
    expect(offsetString('Etc/GMT-7')).toBe('+07:00');
  });
});

describe('parseLocalDateTime', () => {
  it('interprets naive datetimes in the given tz', () => {
    const d = parseLocalDateTime('2026-07-15 10:00', 'Europe/Moscow');
    expect(d?.toISOString()).toBe('2026-07-15T07:00:00.000Z');
  });

  it('respects explicit offsets', () => {
    const d = parseLocalDateTime('2026-07-15T10:00:00+05:00', 'Europe/Moscow');
    expect(d?.toISOString()).toBe('2026-07-15T05:00:00.000Z');
  });

  it('rejects garbage', () => {
    expect(parseLocalDateTime('завтра', 'Europe/Moscow')).toBeNull();
    expect(parseLocalDateTime('', 'Europe/Moscow')).toBeNull();
    expect(parseLocalDateTime(null, 'Europe/Moscow')).toBeNull();
  });
});

describe('resolveTzInput', () => {
  it('maps Russian city aliases', () => {
    expect(resolveTzInput('Москва')).toBe('Europe/Moscow');
    expect(resolveTzInput('екб')).toBe('Asia/Yekaterinburg');
    expect(resolveTzInput('Новосибирск')).toBe('Asia/Novosibirsk');
  });

  it('accepts IANA names as-is', () => {
    expect(resolveTzInput('Europe/Samara')).toBe('Europe/Samara');
  });

  it('maps whole-hour offsets to Etc/GMT zones (inverted sign)', () => {
    expect(resolveTzInput('+3')).toBe('Etc/GMT-3');
    expect(resolveTzInput('-5')).toBe('Etc/GMT+5');
  });

  it('rejects unknown input', () => {
    expect(resolveTzInput('Хогвартс')).toBeNull();
  });
});

describe('todayRange', () => {
  it('spans one local day', () => {
    const { start, end } = todayRange('Europe/Moscow');
    expect(end.getTime() - start.getTime()).toBe(24 * 3600_000 - 1000);
    expect(isValidTimeZone('Europe/Moscow')).toBe(true);
    // "now" is inside the range
    const now = Date.now();
    expect(now).toBeGreaterThanOrEqual(start.getTime());
    expect(now).toBeLessThanOrEqual(end.getTime() + 1000);
  });
});
