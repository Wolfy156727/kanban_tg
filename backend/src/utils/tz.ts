/**
 * Per-user timezone support. Users store an IANA zone name (User.tz);
 * everything else (agent date parsing, /today, reminder formatting) resolves
 * through these helpers, falling back to the server-wide BOT_TZ.
 */

export const DEFAULT_TZ = process.env.BOT_TZ || 'Asia/Yekaterinburg';

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function resolveUserTz(tz?: string | null): string {
  return tz && isValidTimeZone(tz) ? tz : DEFAULT_TZ;
}

/** UTC offset of `tz` at `date`, e.g. "+05:00". */
export function offsetString(tz: string, date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(date);
  const name = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT';
  const m = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return '+00:00'; // plain "GMT" === UTC
  return `${m[1]}${m[2].padStart(2, '0')}:${m[3] || '00'}`;
}

/**
 * Parse "YYYY-MM-DD HH:MM[:SS]" (agent output) as local time in `tz`.
 * Strings that already carry an offset/Z are respected as-is.
 * The offset is sampled at the target date, so no-DST zones are exact.
 */
export function parseLocalDateTime(value: string | null | undefined, tz: string): Date | null {
  if (!value) return null;
  let str = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(str)) return null;
  str = str.replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str)) str += ':00';
  if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(str)) {
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }
  const guess = new Date(str + 'Z');
  if (isNaN(guess.getTime())) return null;
  const d = new Date(str + offsetString(tz, guess));
  return isNaN(d.getTime()) ? null : d;
}

/** "YYYY-MM-DD HH:MM:SS (Zone/Name)" — the agent prompt's current-time anchor. */
export function nowStringInTz(tz: string): string {
  return `${new Date().toLocaleString('sv-SE', { timeZone: tz })} (${tz})`;
}

/** [start, end] of the current calendar day in `tz`. */
export function todayRange(tz: string): { start: Date; end: Date } {
  const dateStr = new Date().toLocaleString('sv-SE', { timeZone: tz }).slice(0, 10);
  const off = offsetString(tz);
  return {
    start: new Date(`${dateStr}T00:00:00${off}`),
    end: new Date(`${dateStr}T23:59:59${off}`),
  };
}

export function formatTimeInTz(date: Date | string, tz: string): string {
  return new Date(date).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: tz });
}

export function formatDateTimeInTz(date: Date | string, tz: string): string {
  return new Date(date).toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: tz,
  });
}

// Common Russian-language shortcuts for /tz.
const TZ_ALIASES: Record<string, string> = {
  'москва': 'Europe/Moscow', 'msk': 'Europe/Moscow', 'мск': 'Europe/Moscow',
  'спб': 'Europe/Moscow', 'питер': 'Europe/Moscow',
  'калининград': 'Europe/Kaliningrad',
  'самара': 'Europe/Samara',
  'екатеринбург': 'Asia/Yekaterinburg', 'екб': 'Asia/Yekaterinburg', 'ekb': 'Asia/Yekaterinburg',
  'омск': 'Asia/Omsk',
  'новосибирск': 'Asia/Novosibirsk', 'нск': 'Asia/Novosibirsk',
  'красноярск': 'Asia/Krasnoyarsk',
  'иркутск': 'Asia/Irkutsk',
  'якутск': 'Asia/Yakutsk',
  'владивосток': 'Asia/Vladivostok',
  'минск': 'Europe/Minsk',
  'киев': 'Europe/Kyiv',
  'алматы': 'Asia/Almaty',
  'ташкент': 'Asia/Tashkent',
  'астана': 'Asia/Almaty',
  'тбилиси': 'Asia/Tbilisi',
  'ереван': 'Asia/Yerevan',
  'баку': 'Asia/Baku',
};

/** User input ("Москва", "Europe/Moscow", "+3", "+03:00") -> IANA zone or null. */
export function resolveTzInput(input: string): string | null {
  const raw = input.trim();
  const alias = TZ_ALIASES[raw.toLowerCase()];
  if (alias) return alias;
  if (isValidTimeZone(raw)) return raw;
  const m = raw.match(/^([+-])(\d{1,2})(?::?(00|30|45))?$/);
  if (m && !m[3]) {
    // Whole-hour offsets map to Etc/GMT zones (note the inverted sign).
    const hours = parseInt(m[2], 10);
    if (hours <= 14) {
      const etc = `Etc/GMT${m[1] === '+' ? '-' : '+'}${hours}`;
      if (isValidTimeZone(etc)) return etc;
    }
  }
  return null;
}
