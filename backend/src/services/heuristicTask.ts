import { parseDurationToMs } from '../utils/duration';
import { parseLocalDateTime } from '../utils/tz';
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

const WORD_HOUR: Record<string, number> = {
  час: 1,
  часа: 1,
  один: 1,
  одну: 1,
  два: 2,
  две: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  восемь: 8,
  девять: 9,
  десять: 10,
  одиннадцать: 11,
  двенадцать: 12,
};

const MONTH_AHEAD = String.raw`(?!\s*(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр))`;
const MERIDIEM = String.raw`(утра|вечера|дня|ночи)`;
const WORD_HOUR_ALT = Object.keys(WORD_HOUR).sort((a, b) => b.length - a.length).join('|');

const REMINDER_OFFSET_SRC = String.raw`(?:напомн[а-яё]*(?:те)?(?:\s+мне)?\s+)?за\s+(полчаса|часик|(?:\d+(?:[.,]\d+)?|один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять)\s*(?:час(?:а|ов)?|минут[а-яё]*|день|дня|дней)|час|день|сутки|сутк[а-яё]*)(?:\s+до)?`;

function reminderOffsetRe(): RegExp {
  return new RegExp(REMINDER_OFFSET_SRC, 'gi');
}

export interface HeuristicInput {
  transcribedText: string;
  telegramUserId: string;
  userName: string;
  tz: string;
  now?: Date;
}

export interface ParsedSchedule {
  due: string | null;
  reminder: string | null;
  title: string;
  askedReminder: boolean;
  hasExplicitTime: boolean;
  hasExplicitDate: boolean;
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

interface ClockHit {
  hour: number;
  minute: number;
  index: number;
  length: number;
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

function formatInTz(date: Date, tz: string): string {
  return date.toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16);
}

function formatNowPlus(now: Date, tz: string, ms: number): string {
  return formatInTz(new Date(now.getTime() + ms), tz);
}

function subtractFromLocal(datetime: string, tz: string, ms: number): string | null {
  const d = parseLocalDateTime(datetime, tz);
  if (!d) return null;
  return formatInTz(new Date(d.getTime() - ms), tz);
}

function applyMeridiem(hour: number, meridiem?: string): number {
  const tag = (meridiem || '').toLowerCase();
  if (tag.startsWith('утр')) return hour === 12 ? 0 : hour;
  if (tag.startsWith('вечер')) return hour < 12 ? hour + 12 : hour;
  if (tag.startsWith('дня')) return hour < 12 && hour !== 0 ? hour + 12 : hour;
  if (tag.startsWith('ноч')) return hour >= 10 && hour < 12 ? hour + 12 : hour;
  return hour;
}

function overlaps(index: number, length: number, ranges: Array<{ start: number; end: number }>): boolean {
  const end = index + length;
  return ranges.some((r) => index < r.end && end > r.start);
}

function extractReminderOffset(text: string): { ms: number; ranges: Array<{ start: number; end: number }> } | null {
  const ranges: Array<{ start: number; end: number }> = [];
  let ms: number | null = null;
  const re = reminderOffsetRe();
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const parsed = parseDurationToMs(m[1] || m[0]);
    if (!parsed || parsed < 60_000) continue;
    ranges.push({ start: m.index, end: m.index + m[0].length });
    if (ms == null) ms = parsed;
  }
  return ms == null ? null : { ms, ranges };
}

function addClock(hits: ClockHit[], hour: number, minute: number, meridiem: string | undefined, index: number, length: number) {
  let h = applyMeridiem(hour, meridiem);
  if (!Number.isFinite(h) || h > 23 || minute > 59) return;
  hits.push({ hour: h, minute, index, length });
}

function extractClocks(text: string, skip: Array<{ start: number; end: number }>): ClockHit[] {
  const hits: ClockHit[] = [];

  const push = (hour: number, minute: number, meridiem: string | undefined, index: number, length: number) => {
    if (overlaps(index, length, skip)) return;
    addClock(hits, hour, minute, meridiem, index, length);
  };

  for (const m of text.matchAll(/полдень/gi)) {
    push(12, 0, undefined, m.index ?? 0, m[0].length);
  }
  for (const m of text.matchAll(/полночь/gi)) {
    push(0, 0, undefined, m.index ?? 0, m[0].length);
  }

  const quarterTo = new RegExp(
    String.raw`без\s+четверти\s+(\d{1,2}|${WORD_HOUR_ALT})\s*${MERIDIEM}?`,
    'gi',
  );
  for (const m of text.matchAll(quarterTo)) {
    const rawHour = WORD_HOUR[m[1].toLowerCase()] ?? parseInt(m[1], 10);
    if (!Number.isFinite(rawHour)) continue;
    let hour = applyMeridiem(rawHour, m[2]);
    let minute = 45;
    hour -= 1;
    if (hour < 0) hour += 24;
    if (!overlaps(m.index ?? 0, m[0].length, skip)) {
      hits.push({ hour, minute, index: m.index ?? 0, length: m[0].length });
    }
  }

  const digitalHm = new RegExp(String.raw`(\d{1,2})[:.](\d{2})\s*${MERIDIEM}?`, 'gi');
  for (const m of text.matchAll(digitalHm)) {
    push(parseInt(m[1], 10), parseInt(m[2], 10), m[3], m.index ?? 0, m[0].length);
  }

  const digitalPrefixed = new RegExp(
    String.raw`(?<!за\s)(?:в|на|к)\s+(\d{1,2})(?!\d)(?:[:.](\d{2}))?${MONTH_AHEAD}\s*(?:час(?:а|ов)?)?\s*${MERIDIEM}?`,
    'gi',
  );
  for (const m of text.matchAll(digitalPrefixed)) {
    push(parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : 0, m[3], m.index ?? 0, m[0].length);
  }

  const digitalMeridiem = new RegExp(String.raw`(?<![:.\d])(\d{1,2})\s*${MERIDIEM}`, 'gi');
  for (const m of text.matchAll(digitalMeridiem)) {
    push(parseInt(m[1], 10), 0, m[2], m.index ?? 0, m[0].length);
  }

  const wordPrefixed = new RegExp(
    String.raw`(?<!за\s)(?:в|на|к)\s+(${WORD_HOUR_ALT})(?:\s+час(?:а|ов)?)?\s*${MERIDIEM}?`,
    'gi',
  );
  for (const m of text.matchAll(wordPrefixed)) {
    const word = m[1].toLowerCase();
    let hour = WORD_HOUR[word];
    if (hour == null) continue;
    if (hour === 1 && !m[2] && /^час/.test(word)) hour = 13;
    push(hour, 0, m[2], m.index ?? 0, m[0].length);
  }

  const wordMeridiem = new RegExp(
    String.raw`(?<!за\s)(${WORD_HOUR_ALT})\s+${MERIDIEM}`,
    'gi',
  );
  for (const m of text.matchAll(wordMeridiem)) {
    const hour = WORD_HOUR[m[1].toLowerCase()];
    if (hour == null) continue;
    push(hour, 0, m[2], m.index ?? 0, m[0].length);
  }

  const afternoon = /после\s+обеда/i.test(text);
  hits.sort((a, b) => a.index - b.index || b.length - a.length);
  const deduped: ClockHit[] = [];
  for (const hit of hits) {
    if (deduped.some((prev) => overlaps(hit.index, hit.length, [{ start: prev.index, end: prev.index + prev.length }]))) {
      continue;
    }
    if (afternoon && hit.hour >= 1 && hit.hour <= 6) {
      hit.hour += 12;
    }
    deduped.push(hit);
  }
  return deduped;
}

const ORDINALS: Array<{ re: RegExp; day: number }> = [
  { re: /перв(?:ого|ое|ый)/i, day: 1 },
  { re: /втор(?:ого|ое)(?!\s*ник)/i, day: 2 },
  { re: /трет(?:ьего|ье|ий)/i, day: 3 },
  { re: /четверт(?:ого|ое|ый)/i, day: 4 },
  { re: /пят(?:ого|ое|ый)/i, day: 5 },
  { re: /шест(?:ого|ое|ой)/i, day: 6 },
  { re: /седьм(?:ого|ое|ой)/i, day: 7 },
  { re: /восьм(?:ого|ое|ой)/i, day: 8 },
  { re: /девят(?:ого|ое|ый)/i, day: 9 },
  { re: /десят(?:ого|ое|ый)/i, day: 10 },
];

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function normalizeDate(today: LocalDate, month: number, d: number): LocalDate {
  let y = today.y;
  if (month < today.m || (month === today.m && d < today.d)) y += 1;
  const last = daysInMonth(y, month);
  if (d > last) {
    const extra = d - last;
    if (month === 12) return { y: y + 1, m: 1, d: extra };
    return { y, m: month + 1, d: extra };
  }
  return { y, m: month, d };
}

function parseNamedOrNumericDate(text: string, today: LocalDate): LocalDate | null {
  const named = text.match(/(\d{1,2})\s*(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i);
  if (named) {
    const d = parseInt(named[1], 10);
    const month = MONTHS.find((item) => item.re.test(named[2]))?.month;
    if (!month || d < 1) return null;
    return normalizeDate(today, month, d);
  }

  const monthWord = text.match(/(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i);
  if (monthWord) {
    const month = MONTHS.find((item) => item.re.test(monthWord[1]))?.month;
    const ord = ORDINALS.find((item) => item.re.test(text));
    if (month && ord) return normalizeDate(today, month, ord.day);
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
  const nextWeek = /следующ/i.test(text) || /следующей\s+недел/i.test(text);
  for (const { re, day } of WEEKDAY_INDEX) {
    if (!re.test(text)) continue;
    let delta = (day - today.weekday + 7) % 7;
    if (delta === 0) {
      const timePassed = clock
        ? clock.hour < today.hour || (clock.hour === today.hour && clock.minute <= today.minute)
        : false;
      if (nextWeek || timePassed) delta = 7;
    } else if (nextWeek) {
      delta += 7;
    }
    return addDays(today, delta);
  }
  return null;
}

function defaultClockFromWords(text: string): { hour: number; minute: number } | null {
  if (/не\s+раньше\s+(девяти|девять|21)/i.test(text)) return { hour: 21, minute: 0 };
  if (/(^|[^\p{L}])утром(?!\s+\d)|с утра/iu.test(text)) return { hour: 9, minute: 0 };
  if (/(^|[^\p{L}])вечер(?:ом)?(?!\s+\d)/iu.test(text)) return { hour: 18, minute: 0 };
  if (/(^|[^\p{L}])дн[её]м(?!\s+\d)/iu.test(text)) return { hour: 13, minute: 0 };
  return null;
}

function isReminder(text: string): boolean {
  return /напомн/i.test(text);
}

function stripTaskPrefixes(text: string): string {
  return text
    .replace(/^\s*(пожалуйста[,!\s]*)+/i, '')
    .replace(/^(ээ+|эм+|ну|слушай|это\s+самое|как\s+бы|создай-ка)[\s,.]*/gi, '')
    .replace(/^\s*(напомни(те)?|напомнить)\s*,?\s*(мне|нам)?\s*/i, '')
    .replace(/^\s*(создай|создать|поставь|поставить)\s+(мне\s+)?(задачу\s+)?(мне\s+)?/i, '')
    .replace(/^\s*задач[ауе]\s*[:\-–—]?\s*/i, '')
    .replace(/\bзадач[ауе]\s+/gi, ' ')
    .trim();
}

/** Drop discourse fillers that survive after schedule stripping («что концерт»). */
function stripDiscourseFillers(text: string): string {
  let t = text.trim();
  for (let i = 0; i < 4; i++) {
    const next = t
      .replace(/^(что|чтобы|типа|надо|нужно|это|ну)[,!]?\s+/i, '')
      .replace(/^(про|о)\s+/i, '')
      .trim();
    if (next === t) break;
    t = next;
  }
  return t;
}

function finalizeTitle(text: string): string {
  return capitalize(
    preferActionClause(
      stripDiscourseFillers(text)
        .replace(/\s{2,}/g, ' ')
        .replace(/^[,.\-–—:;!?\s]+|[,.\-–—:;!?\s]+$/g, '')
        .trim(),
    ),
  ).slice(0, 500);
}

function titleNeedsHeuristicOverride(current: string, heuristic: string): boolean {
  if (!heuristic || !looksLikeActionTitle(heuristic)) return false;
  if (!current) return true;
  if (titleHasScheduleNoise(current)) return true;
  if (/^(что|чтобы|типа|надо|нужно|это|ну)\b/i.test(current)) return true;
  if (/напомн|создай|создать\s+задач/i.test(current)) return true;
  if (heuristic.length + 8 < current.length) return true;
  // Prefer heuristic when both look short but heuristic dropped fillers.
  const curNorm = current.toLowerCase().replace(/\s+/g, ' ').trim();
  const hNorm = heuristic.toLowerCase().replace(/\s+/g, ' ').trim();
  if (curNorm !== hNorm && curNorm.endsWith(hNorm)) return true;
  if (curNorm.startsWith('что ') && hNorm === curNorm.slice(4)) return true;
  return false;
}

function stripWhenPhrases(text: string): string {
  return text
    .replace(reminderOffsetRe(), ' ')
    .replace(/напомн[а-яё]*/gi, ' ')
    .replace(/на\s+следующей\s+неделе/gi, ' ')
    .replace(/следующ[а-яё]*\s+(недел[а-яё]*|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)/gi, ' ')
    .replace(/следующей\s+недел[а-яё]*/gi, ' ')
    .replace(/(сегодня|завтра|послезавтра)/gi, ' ')
    .replace(/(?:во?|на)\s+(эту|этот|этом)?\s*(понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)/gi, ' ')
    .replace(/без\s+четверти/gi, ' ')
    .replace(/после\s+обеда/gi, ' ')
    .replace(/того\s+же\s+дня/gi, ' ')
    .replace(/накануне/gi, ' ')
    .replace(/в\s+это\s+же\s+время/gi, ' ')
    .replace(/не\s+раньше\s+\S+/gi, ' ')
    .replace(/без\s+напоминания/gi, ' ')
    .replace(/только\s+дедлайн:?/gi, ' ')
    .replace(/не\s+в\s+день\s+дедлайна/gi, ' ')
    .replace(/не\s+ставь\s+дедлайн[^:]*:?/gi, ' ')
    .replace(/приоритет\s+[а-яё]+/gi, ' ')
    .replace(/колонка\s+\S+/gi, ' ')
    .replace(/я\s+в\s+[а-яё]+,?\s*поставь\s+правильно/gi, ' ')
    .replace(/проверь,?\s+что\s+дата\s+живая/gi, ' ')
    .replace(/не\s+путать\s+с[^—–.]*/gi, ' ')
    .replace(/если\s+я\s+написал[^—–]*/gi, ' ')
    .replace(/последн[а-яё]*\s+день\s+месяца/gi, ' ')
    .replace(/перв(?:ого|ое|ый)|втор(?:ого|ое)|трет(?:ьего|ье)/gi, ' ')
    .replace(/(\d{1,2})\s*(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/gi, ' ')
    .replace(/(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/gi, ' ')
    .replace(
      /через\s+(?:полчаса|(?:\d+(?:[.,]\d+)?\s*)?(?:с\s+половиной\s+)?(?:минут[а-яё]*|час[а-яё]*|день|дня|дней|недел[а-яё]*|секунд[а-яё]*|сутк[а-яё]*)|(?:полтора|полторы|пару|один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять)(?:\s+с\s+половиной)?\s*(?:минут[а-яё]*|час[а-яё]*|день|дня|дней|недел[а-яё]*))/gi,
      ' ',
    )
    .replace(new RegExp(String.raw`(?:в|на|к)\s+\d{1,2}(?:[:.]\d{2})?\s*(?:час(?:а|ов)?)?\s*${MERIDIEM}?`, 'gi'), ' ')
    .replace(new RegExp(String.raw`(?:в|на|к)\s+(?:${WORD_HOUR_ALT})(?:\s+час(?:а|ов)?)?\s*${MERIDIEM}?`, 'gi'), ' ')
    .replace(new RegExp(String.raw`(?:${WORD_HOUR_ALT})\s+${MERIDIEM}`, 'gi'), ' ')
    .replace(new RegExp(String.raw`\d{1,2}\s*${MERIDIEM}`, 'gi'), ' ')
    .replace(/\d{1,2}[:.]\d{2}/g, ' ')
    .replace(/по\s+москв[а-яё]*/gi, ' ')
    .replace(/(вечером|утром|днём|днем|ночью|полдень|полночь|часов|часик)/gi, ' ')
    .replace(/(^|[^а-яё])(ить|ик)([^а-яё]|$)/gi, '$1 $3')
    .replace(/[«»"]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,.\-–—:;]\s*|[,.\-–—:;]\s*$/g, '')
    .replace(/^(на|во?|и|за|до|мне)\s+/gi, '')
    .replace(/^(что|чтобы|типа|надо|нужно|это|ну)[,!]?\s+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,.\-–—\s]+|[,.\-–—\s]+$/g, '')
    .trim();
}

function capitalize(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function titleHasScheduleNoise(title: string): boolean {
  return /напомн|понедельник|вторник|сред|четверг|пятниц|суббот|воскресень|завтра|сегодня|послезавтра|\b\d{1,2}\s*(утра|вечера|дня|ночи)|в\s+\d{1,2}/i.test(title);
}

function looksLikeActionTitle(title: string): boolean {
  return title.length >= 3 && !/^(мне|нам|на|в|за|до|там)$/i.test(title);
}

/** Keep «Проверить духовку», drop a trailing aside like «там утка». */
function preferActionClause(title: string): string {
  const parts = title.split(/\s*[—–]\s*/);
  if (parts.length < 2) return title;
  const head = parts[0].trim();
  if (head.split(/\s+/).length >= 2 && looksLikeActionTitle(head)) return head;
  return title;
}

export function parseSchedule(text: string, tz: string, now: Date): ParsedSchedule {
  const raw = (text || '').trim();
  const today = localNow(now, tz);
  const askedReminder = isReminder(raw);
  const offset = extractReminderOffset(raw);
  const skip = offset?.ranges ?? [];
  const clocks = extractClocks(raw, skip);

  let dueClock: ClockHit | null = null;
  let reminderClock: ClockHit | null = null;
  if (clocks.length >= 2 && askedReminder && !offset) {
    const remindAt = raw.search(/напомн/i);
    reminderClock = clocks.reduce((best, cur) => {
      const bestDist = Math.abs(best.index - remindAt);
      const curDist = Math.abs(cur.index - remindAt);
      return curDist < bestDist ? cur : best;
    });
    dueClock = clocks.find((c) => c !== reminderClock) || clocks[0];
  } else if (clocks.length) {
    dueClock = clocks[0];
  }

  let relativeDue: string | null = null;
  const through = raw.match(/через\s+[^.,;]+/i);
  if (through) {
    const ms = parseDurationToMs(through[0]);
    if (ms && ms >= 60_000) relativeDue = formatNowPlus(now, tz, ms);
  }

  const named = parseNamedOrNumericDate(raw, today);
  let date: LocalDate | null = named;
  if (!date && /последн[а-яё]*\s+день\s+месяца/i.test(raw)) {
    date = { y: today.y, m: today.m, d: daysInMonth(today.y, today.m) };
    if (date.d < today.d) {
      const nm = today.m === 12 ? 1 : today.m + 1;
      const ny = today.m === 12 ? today.y + 1 : today.y;
      date = { y: ny, m: nm, d: daysInMonth(ny, nm) };
    }
  }
  if (!date) {
    if (/послезавтра/i.test(raw)) date = addDays(today, 2);
    else if (/завтра/i.test(raw)) date = addDays(today, 1);
    else if (/сегодня/i.test(raw)) date = today;
    else date = parseWeekday(raw, today, dueClock);
  }

  const fuzzyClock = dueClock || defaultClockFromWords(raw);
  const hasExplicitTime = Boolean(dueClock || reminderClock || relativeDue);
  const hasExplicitDate = Boolean(named || /завтра|послезавтра|сегодня|понедельн|вторник|сред|четверг|пятниц|суббот|воскресень/i.test(raw));

  let due: string | null = relativeDue;
  if (!due && (date || fuzzyClock)) {
    const resolved = date || today;
    const hour = fuzzyClock?.hour ?? 9;
    const minute = fuzzyClock?.minute ?? 0;
    due = formatAgentDate(resolved, hour, minute);
    if (/по\s+москв/i.test(raw)) {
      const asMsk = parseLocalDateTime(due, 'Europe/Moscow');
      if (asMsk) due = formatInTz(asMsk, tz);
    }
  }

  const noReminder = /без\s+напоминания/i.test(raw);
  let reminder: string | null = null;
  if (!noReminder && reminderClock && due) {
    const dueDate = due.slice(0, 10);
    const [y, m, d] = dueDate.split('-').map(Number);
    let remDate = { y, m, d };
    if (/накануне/i.test(raw)) remDate = addDays(remDate, -1);
    reminder = formatAgentDate(remDate, reminderClock.hour, reminderClock.minute);
  } else if (!noReminder && offset && due) {
    reminder = subtractFromLocal(due, tz, offset.ms);
  } else if (!noReminder && askedReminder && due && !offset) {
    reminder = due;
  }

  let title = stripWhenPhrases(stripTaskPrefixes(raw));
  if (!title) title = raw;
  title = finalizeTitle(title);
  if (!title) title = finalizeTitle(raw) || raw.slice(0, 500);

  return { due, reminder, title, askedReminder, hasExplicitTime, hasExplicitDate };
}

/**
 * Overlay deterministic date/time/reminder parsing onto an LLM (or heuristic)
 * result. Explicit phrases like «час дня» and «напомнить за час» win over a
 * model that defaulted to 09:00 or copied the deadline into the reminder.
 */
export function refineAgentSchedule(agent: AgentResult, text: string, tz: string, now = new Date()): AgentResult {
  if (!agent.is_task) return agent;
  const parsed = parseSchedule(text, tz, now);
  const next: AgentResult = { ...agent };

  if (parsed.due && (parsed.hasExplicitTime || parsed.hasExplicitDate || !agent.due_datetime)) {
    next.due_datetime = parsed.due;
  }
  if (parsed.askedReminder || parsed.reminder) {
    next.reminder_datetime = parsed.reminder;
  } else if (parsed.due && agent.reminder_datetime && agent.reminder_datetime === (agent.due_datetime || parsed.due)) {
    next.reminder_datetime = null;
  }
  if (parsed.title && titleNeedsHeuristicOverride(agent.task_title || '', parsed.title)) {
    next.task_title = parsed.title;
  } else if (next.task_title) {
    next.task_title = finalizeTitle(next.task_title) || next.task_title;
  }
  if (next.due_datetime) {
    next.missing_fields = (next.missing_fields || []).filter((f) => !/срок|время|дат/i.test(f));
  }
  return next;
}

export function refineAgentUpdate(upd: AgentUpdateResult, instruction: string, tz: string, now = new Date()): AgentUpdateResult {
  const parsed = parseSchedule(instruction, tz, now);
  if (!parsed.due && !parsed.reminder) return upd;
  if (upd.mark_done) return upd;

  return {
    ...upd,
    understood: true,
    due_datetime: parsed.due ?? upd.due_datetime,
    reminder_datetime: parsed.askedReminder || parsed.reminder ? parsed.reminder : upd.reminder_datetime,
  };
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

  const parsed = parseSchedule(raw, input.tz, now);
  const reminder = parsed.askedReminder;

  return {
    is_task: true,
    task_title: parsed.title,
    task_description: raw !== parsed.title ? raw : null,
    task_type: reminder ? 'напоминание' : 'личная задача',
    author_telegram_id: input.telegramUserId,
    assignee_name: input.userName,
    assignee_telegram_id: input.telegramUserId,
    due_datetime: parsed.due,
    reminder_datetime: parsed.reminder,
    notify_assignee: true,
    notify_author: reminder,
    priority: 'обычная',
    status: 'Новая',
    source: 'heuristic_fallback',
    original_text: raw,
    missing_fields: parsed.due ? [] : ['срок'],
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

  const parsed = parseSchedule(text, tz, now);
  if (!parsed.due && !parsed.reminder) {
    return { understood: false, reason: 'Не удалось разобрать дату или время без AI' };
  }
  return {
    understood: true,
    due_datetime: parsed.due,
    reminder_datetime: parsed.reminder,
  };
}
