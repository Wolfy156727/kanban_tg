import { parseDurationToMs } from '../utils/duration';
import type { AgentResult, AgentUpdateResult } from './MistralService';

const SMALLTALK =
  /^(привет|хай|hello|hi|здравствуй(те)?|спасибо|благодарю|ок|окей|okay|ага|угу|понял(а)?|хорошо|ладно|лол|👍|👌)[\s!.]*$/i;

const WEEKDAY_INDEX: Array<{ re: RegExp; day: number }> = [
  { re: /воскресень/i, day: 0 },
  { re: /понедельн/i, day: 1 },
  { re: /вторник/i, day: 2 },
  { re: /сред/i, day: 3 },
  { re: /четверг/i, day: 4 },
  { re: /пятниц/i, day: 5 },
  { re: /суббот/i, day: 6 },
];

const MONTHS: Array<{ re: RegExp; month: number }> = [
  { re: /январ/i, month: 1 },
  { re: /феврал/i, month: 2 },
  { re: /март/i, month: 3 },
  { re: /апрел/i, month: 4 },
  { re: /ма[йя]/i, month: 5 },
  { re: /июн/i, month: 6 },
  { re: /июл/i, month: 7 },
  { re: /август/i, month: 8 },
  { re: /сентябр/i, month: 9 },
  { re: /октябр/i, month: 10 },
  { re: /ноябр/i, month: 11 },
  { re: /декабр/i, month: 12 },
];

export interface HeuristicInput {
  transcribedText: string;
  telegramUserId: string;
  userName: string;
  tz: string;
  now?: Date;
}

interface LocalDate {
  y: number;
  m: number;
  d: number;
}

interface LocalNow extends LocalDate {
  hour: number;
  minute: number;
  weekday: number;
}

function localNow(now: Date, tz: string): LocalNow {
  const stamp = now.toLocaleString('sv-SE', { timeZone: tz });
  const [date, time] = stamp.split(' ');
  const [y, m, d] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, hour, minute, weekday };
}

function addDays(date: LocalDate, days: number): LocalDate {
  const dt = new Date(Date.UTC(date.y, date.m - 1, date.d + days));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function formatAgentDate(date: LocalDate, hour: number, minute: number): string {
  return `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function formatNowPlus(now: Date, tz: string, ms: number): string {
  return new Date(now.getTime() + ms).toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16);
}

function applyMeridiem(hour: number, meridiem?: string): number {
  const tag = (meridiem || '').toLowerCase();
  if (tag.startsWith('утр')) return hour === 12 ? 0 : hour;
  if (tag.startsWith('вечер')) return hour < 12 ? hour + 12 : hour;
  if (tag.startsWith('дня')) return hour < 12 && hour !== 0 ? hour + 12 : hour;
  if (tag.startsWith('ноч')) return hour >= 10 && hour < 12 ? hour + 12 : hour;
  return hour;
}

function parseClock(text: string): { hour: number; minute: number } | null {
  const monthAhead = String.raw`(?!\s*(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр))`;
  const m =
    text.match(new RegExp(String.raw`(?:в|на)\s+(\d{1,2})(?!\d)(?:[:.](\d{2}))?${monthAhead}\s*(?:час(?:а|ов)?)?\s*(утра|вечера|дня|ночи)?`, 'i')) ||
    text.match(/(\d{1,2})[:.](\d{2})\s*(утра|вечера|дня|ночи)?/i) ||
    text.match(/(\d{1,2})\s+час(?:а|ов)?\s*(утра|вечера|дня|ночи)?/i);
  if (!m) return null;
  let hour = parseInt(m[1], 10);
  const minute = m[2] && /^\d{2}$/.test(m[2]) ? parseInt(m[2], 10) : 0;
  const meridiem = m[3];
  if (!Number.isFinite(hour) || hour > 23 || minute > 59) return null;
  hour = applyMeridiem(hour, meridiem);
  if (hour > 23) return null;
  return { hour, minute };
}

function parseNamedOrNumericDate(text: string, today: LocalDate): LocalDate | null {
  const named = text.match(/(\d{1,2})\s*(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i);
  if (named) {
    const d = parseInt(named[1], 10);
    const month = MONTHS.find((item) => item.re.test(named[2]))?.month;
    if (!month || d < 1 || d > 31) return null;
    let y = today.y;
    if (month < today.m || (month === today.m && d < today.d)) y += 1;
    return { y, m: month, d };
  }

  const dotted = text.match(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/);
  if (dotted) {
    const d = parseInt(dotted[1], 10);
    const month = parseInt(dotted[2], 10);
    let y = dotted[3] ? parseInt(dotted[3], 10) : today.y;
    if (y < 100) y += 2000;
    if (month < 1 || month > 12 || d < 1 || d > 31) return null;
    if (!dotted[3] && (month < today.m || (month === today.m && d < today.d))) y += 1;
    return { y, m: month, d };
  }

  return null;
}

function parseWeekday(text: string, today: LocalNow, clock: { hour: number; minute: number } | null): LocalDate | null {
  const nextWeek = /следующ/i.test(text);
  for (const { re, day } of WEEKDAY_INDEX) {
    if (!re.test(text)) continue;
    let delta = (day - today.weekday + 7) % 7;
    if (delta === 0) {
      const timePassed = clock
        ? clock.hour < today.hour || (clock.hour === today.hour && clock.minute <= today.minute)
        : false;
      if (nextWeek || timePassed) delta = 7;
    } else if (nextWeek) {
      // "в пятницу на следующей неделе" said on Wednesday → next week's Friday.
      delta += 7;
    }
    return addDays(today, delta);
  }
  return null;
}

function parseWhen(text: string, tz: string, now: Date): { datetime: string } | null {
  const today = localNow(now, tz);
  if (/через\s+/i.test(text)) {
    const ms = parseDurationToMs(text);
    if (ms && ms >= 60_000) {
      return { datetime: formatNowPlus(now, tz, ms) };
    }
  }

  const clock = parseClock(text);
  const named = parseNamedOrNumericDate(text, today);
  let date: LocalDate | null = named;
  if (!date) {
    if (/послезавтра/i.test(text)) date = addDays(today, 2);
    else if (/завтра/i.test(text)) date = addDays(today, 1);
    else if (/сегодня/i.test(text)) date = today;
    else date = parseWeekday(text, today, clock);
  }
  if (!date && !clock) return null;

  const resolved = date || today;
  const hour = clock?.hour ?? 9;
  const minute = clock?.minute ?? 0;
  return { datetime: formatAgentDate(resolved, hour, minute) };
}

function stripTaskPrefixes(text: string): string {
  return text
    .replace(/^\s*(пожалуйста[,!\s]*)+/i, '')
    .replace(/^\s*(напомни(те)?|напомнить)\s+(мне|нам)?\s*/i, '')
    .replace(/^\s*(создай|создать|поставь|поставить)\s+(мне\s+)?(задачу\s+)?(мне\s+)?/i, '')
    .replace(/^\s*задач[ауе]\s*[:\-–—]\s*/i, '')
    .trim();
}

function stripWhenPhrases(text: string): string {
  return text
    .replace(/\bна\s+следующей\s+неделе\b/gi, ' ')
    .replace(/\b(сегодня|завтра|послезавтра)\b/gi, ' ')
    .replace(/\bв\s+(понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)\b/gi, ' ')
    .replace(/\b(\d{1,2})\s*(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\b/gi, ' ')
    .replace(/\bчерез\s+\S+(?:\s+\S+){0,3}/gi, ' ')
    .replace(/\b(?:в|на)\s+\d{1,2}(?:[:.]\d{2})?\s*(?:час(?:а|ов)?)?\s*(утра|вечера|дня|ночи)?\b/gi, ' ')
    .replace(/\b\d{1,2}[:.]\d{2}\b/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,.\-–—\s]+|[,.\-–—\s]+$/g, '')
    .trim();
}

function capitalize(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isReminder(text: string): boolean {
  return /напомн/i.test(text);
}

function isSmallTalk(text: string): boolean {
  return SMALLTALK.test(text.trim());
}

/**
 * Local stand-in for Mistral analysis. Used when the API is rate-limited or
 * down so a message like «Напомни починить бот канбан» still becomes a card.
 */
export function heuristicAnalyzeTask(input: HeuristicInput): AgentResult {
  const raw = (input.transcribedText || '').trim();
  const now = input.now ?? new Date();

  if (!raw || isSmallTalk(raw)) {
    return {
      is_task: false,
      reason: 'Похоже на обычное сообщение, а не на задачу',
      original_text: raw,
    };
  }

  const when = parseWhen(raw, input.tz, now);
  const reminder = isReminder(raw);
  let title = stripWhenPhrases(stripTaskPrefixes(raw));
  if (!title) title = raw;
  title = capitalize(title).slice(0, 500);

  return {
    is_task: true,
    task_title: title,
    task_description: raw !== title ? raw : null,
    task_type: reminder ? 'напоминание' : 'личная задача',
    author_telegram_id: input.telegramUserId,
    assignee_name: input.userName,
    assignee_telegram_id: input.telegramUserId,
    due_datetime: when?.datetime ?? null,
    reminder_datetime: when?.datetime ?? null,
    notify_assignee: true,
    notify_author: reminder,
    priority: 'обычная',
    status: 'Новая',
    source: 'heuristic_fallback',
    original_text: raw,
    missing_fields: when ? [] : ['срок'],
    clarification_question: null,
  };
}

/** Best-effort card-reply parser for when Mistral cannot analyse an edit. */
export function heuristicAnalyzeTaskUpdate(instruction: string, tz: string, now = new Date()): AgentUpdateResult {
  const text = (instruction || '').trim();
  if (!text) {
    return { understood: false, reason: 'Пустая правка' };
  }
  if (/^(готово|сделал[аои]?|выполнил[аои]?|закрыть)[\s!.]*$/i.test(text)) {
    return { understood: true, mark_done: true };
  }

  const when = parseWhen(text, tz, now);
  if (!when) {
    return { understood: false, reason: 'Не удалось разобрать дату или время без AI' };
  }
  return {
    understood: true,
    due_datetime: when.datetime,
    reminder_datetime: when.datetime,
  };
}
