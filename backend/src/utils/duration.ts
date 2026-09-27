/** Parse a free-form Russian duration ("20 минут", "через 2 часа", "два дня",
 *  "полчаса", "1.5 часа") into milliseconds. Returns null if not recognised. */
const WORD_NUMBERS: Record<string, number> = {
  'ноль': 0, 'один': 1, 'одну': 1, 'одна': 1, 'полтора': 1.5, 'полторы': 1.5,
  'два': 2, 'две': 2, 'пару': 2, 'три': 3, 'четыре': 4, 'пять': 5, 'шесть': 6,
  'семь': 7, 'восемь': 8, 'девять': 9, 'десять': 10, 'пятнадцать': 15,
  'двадцать': 20, 'тридцать': 30, 'сорок': 40, 'пятьдесят': 50,
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

export function parseDurationToMs(input: string): number | null {
  const t = (input || '').toLowerCase().trim();
  if (!t) return null;

  if (/полчаса/.test(t)) return 30 * MIN;
  if (/часик/.test(t)) return HOUR;
  if (/час[а-я]*\s+и\s+полчаса/.test(t)) return HOUR + 30 * MIN;

  // Find a number: digits first, then a word number.
  let num: number | null = null;
  const digit = t.match(/\d+([.,]\d+)?/);
  if (digit) {
    num = parseFloat(digit[0].replace(',', '.'));
  } else {
    for (const [w, n] of Object.entries(WORD_NUMBERS)) {
      // JS \b is ASCII-only and never matches around Cyrillic — use explicit
      // non-letter (or string edge) boundaries instead.
      if (new RegExp('(^|[^а-яёa-z])' + w + '([^а-яёa-z]|$)', 'i').test(t)) { num = n; break; }
    }
  }

  const hasWeek = /недел/.test(t);
  const hasDay = /день|дня|дней|дн[её]к|сутк|сут\b/.test(t);
  const hasHour = /час|\bч\b/.test(t);
  const hasMin = /мин|\bм\b/.test(t);

  if (num === null) {
    // bare unit words → 1
    if (hasWeek) return WEEK;
    if (hasDay) return DAY;
    if (hasHour) return HOUR;
    if (hasMin) return null; // "минут" without a number is ambiguous
    return null;
  }

  if (/с\s+половиной/.test(t)) num += 0.5;

  if (hasWeek) return num * WEEK;
  if (hasDay) return num * DAY;
  if (hasHour) return num * HOUR;
  if (hasMin) return num * MIN;
  // number without a clear unit → assume minutes
  return num * MIN;
}

export function humanizeMs(ms: number): string {
  if (ms >= DAY) {
    const d = Math.round(ms / DAY);
    return `${d} ${plural(d, 'день', 'дня', 'дней')}`;
  }
  if (ms >= HOUR) {
    const h = Math.round(ms / HOUR);
    return `${h} ${plural(h, 'час', 'часа', 'часов')}`;
  }
  const m = Math.max(1, Math.round(ms / MIN));
  return `${m} ${plural(m, 'минуту', 'минуты', 'минут')}`;
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}
