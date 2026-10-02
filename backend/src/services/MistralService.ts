import { z } from 'zod';

/**
 * Thin client over the Mistral API used for:
 *   1. Voice -> text transcription (Voxtral audio model)
 *   2. Text -> structured task analysis (chat completions, JSON mode)
 *
 * Configuration is read from the environment so the same Mistral key that is
 * already used elsewhere on the server can be reused:
 *   MISTRAL_API_KEY            - required for live calls
 *   MISTRAL_MODEL              - chat model for analysis (default mistral-large-latest)
 *   MISTRAL_FALLBACK_MODEL     - used after the primary model is rate-limited (default mistral-medium-latest)
 *   MISTRAL_TRANSCRIBE_MODEL   - audio model (default voxtral-mini-latest)
 *   MISTRAL_BASE_URL           - API base (default https://api.mistral.ai/v1)
 */

const BASE_URL = (process.env.MISTRAL_BASE_URL || 'https://api.mistral.ai/v1').replace(/\/$/, '');
const CHAT_MODEL = process.env.MISTRAL_MODEL || 'mistral-large-latest';
const TRANSCRIBE_MODEL = process.env.MISTRAL_TRANSCRIBE_MODEL || 'voxtral-mini-latest';

function getKey(): string {
  const key = process.env.MISTRAL_API_KEY;
  if (!key) {
    throw new Error('MISTRAL_API_KEY is not set in environment variables');
  }
  return key;
}

export function isMistralConfigured(): boolean {
  return Boolean(process.env.MISTRAL_API_KEY);
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

function retryDelayMs(resp: Response | undefined, attempt: number): number {
  const header = resp?.headers.get('retry-after');
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 20_000);
  }
  const base = 800 * 2 ** (attempt - 1);
  return Math.min(base + Math.floor(Math.random() * 250), 12_000);
}

/**
 * Retries a request builder on network/timeout errors and on transient HTTP
 * statuses (429 rate limit, 5xx). The builder is called fresh each attempt so
 * a new AbortSignal (and request body) is used per try.
 */
async function fetchWithRetry(makeReq: () => Promise<Response>, attempts = 3): Promise<Response> {
  let lastErr: any;
  let lastResp: Response | undefined;
  for (let i = 1; i <= attempts; i++) {
    try {
      const resp = await makeReq();
      if (RETRYABLE_STATUS.has(resp.status) && i < attempts) {
        const wait = retryDelayMs(resp, i);
        console.warn(`[Mistral] HTTP ${resp.status}, retry in ${wait}ms (${i}/${attempts})`);
        await new Promise((r) => setTimeout(r, wait));
        lastResp = resp;
        continue;
      }
      return resp;
    } catch (err: any) {
      lastErr = err;
      console.error(`[Mistral] request attempt ${i}/${attempts} failed: ${err?.name} ${err?.message}`);
      if (i < attempts) await new Promise((r) => setTimeout(r, 400 * i));
    }
  }
  if (lastResp) return lastResp;
  throw lastErr;
}

function chatModels(): string[] {
  const primary = CHAT_MODEL;
  const fallback = (process.env.MISTRAL_FALLBACK_MODEL || 'mistral-medium-latest').trim();
  return fallback && fallback !== primary ? [primary, fallback] : [primary];
}

async function chatJson(
  messages: Array<{ role: string; content: string }>,
  model: string,
): Promise<any> {
  const payload = JSON.stringify({
    model,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages,
  });

  const resp = await fetchWithRetry(() =>
    fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${getKey()}`,
        'Content-Type': 'application/json',
      },
      body: payload,
      signal: AbortSignal.timeout(25_000),
    })
  );

  const raw = await resp.text();
  if (!resp.ok) {
    throw new Error(`Mistral analysis failed (${resp.status}): ${raw.slice(0, 500)}`);
  }

  let envelope: any;
  try {
    envelope = JSON.parse(raw);
  } catch {
    throw new Error(`Mistral analysis returned non-JSON envelope: ${raw.slice(0, 200)}`);
  }

  const content = envelope?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Mistral analysis returned empty content');
  }

  try {
    return typeof content === 'string' ? JSON.parse(content) : content;
  } catch {
    const cleaned = String(content)
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/i, '')
      .trim();
    return JSON.parse(cleaned);
  }
}

// ---- Structured agent result -------------------------------------------------

const stringOrNumber = z.union([z.string(), z.number()]).transform((v) => String(v));

export const AgentEntitiesSchema = z
  .object({
    people: z.array(z.string()).default([]),
    companies: z.array(z.string()).default([]),
    clients: z.array(z.string()).default([]),
    addresses: z.array(z.string()).default([]),
    phones: z.array(z.string()).default([]),
    objects: z.array(z.string()).default([]),
  })
  .partial()
  .transform((e) => ({
    people: e.people ?? [],
    companies: e.companies ?? [],
    clients: e.clients ?? [],
    addresses: e.addresses ?? [],
    phones: e.phones ?? [],
    objects: e.objects ?? [],
  }));

export const AgentResultSchema = z.object({
  is_task: z.boolean(),
  reason: z.string().nullish(),
  task_title: z.string().nullish(),
  task_description: z.string().nullish(),
  task_type: z.string().nullish(),
  author_telegram_id: stringOrNumber.nullish(),
  assignee_name: z.string().nullish(),
  assignee_telegram_id: stringOrNumber.nullish(),
  due_datetime: z.string().nullish(),
  reminder_datetime: z.string().nullish(),
  notify_assignee: z.boolean().nullish(),
  notify_author: z.boolean().nullish(),
  priority: z.string().nullish(),
  status: z.string().nullish(),
  source: z.string().nullish(),
  original_text: z.string().nullish(),
  detected_entities: AgentEntitiesSchema.nullish(),
  target_column: z.string().nullish(),
  missing_fields: z.array(z.string()).nullish(),
  clarification_question: z.string().nullish(),
});

export type AgentResult = z.infer<typeof AgentResultSchema>;

// ---- Structured task-update result (reply-to-card editing) -------------------

export const AgentUpdateSchema = z.object({
  understood: z.boolean(),
  reason: z.string().nullish(),
  task_title: z.string().nullish(),
  task_description: z.string().nullish(),
  due_datetime: z.string().nullish(),
  clear_due: z.boolean().nullish(),
  reminder_datetime: z.string().nullish(),
  clear_reminder: z.boolean().nullish(),
  priority: z.string().nullish(),
  add_comment: z.string().nullish(),
  mark_done: z.boolean().nullish(),
});

export type AgentUpdateResult = z.infer<typeof AgentUpdateSchema>;

// ---- The system prompt (verbatim from the requirement, §20) ------------------

function buildSystemPrompt(): string {
  return `Ты — интеллектуальный агент для анализа голосовых сообщений, отправленных в Telegram-бот для постановки задач на канбан-доске.

Тебе на вход приходит текст, полученный после расшифровки голосового сообщения пользователя.

Твоя задача — проанализировать текст и определить, является ли он задачей, напоминанием, поручением или обычным сообщением.

Если сообщение содержит задачу, ты должен выделить из него структурированные данные для создания карточки на канбан-доске.

Проанализируй текст и определи:
1. Есть ли в сообщении задача.
2. Что именно нужно сделать.
3. Кому предназначена задача.
4. Кто должен быть ответственным исполнителем.
5. Когда задача должна быть выполнена.
6. Когда нужно отправить напоминание.
7. Нужно ли напоминание автору задачи.
8. Нужно ли уведомление ответственному исполнителю.
9. Есть ли в задаче конкретный человек, клиент, компания, адрес или объект.
10. Есть ли важные детали, которые нужно сохранить в описании задачи.
11. Достаточно ли данных для создания задачи.
12. Какие данные нужно уточнить, если информации недостаточно.

Правила анализа:
- Если пользователь говорит «напомни мне», значит задача предназначена самому автору сообщения.
- Если пользователь говорит «напомни Ивану», «поставь Ивану задачу», «пусть Сергей сделает», значит задача предназначена другому человеку.
- Если в сообщении указано время, дата или срок, их нужно преобразовать в конкретную дату и время относительно текущей даты и времени.
- due_datetime и reminder_datetime — РАЗНЫЕ поля. Дедлайн = когда делать дело. Напоминание = когда пингануть. Не копируй одно в другое без причины.
- «напомнить за час / за 30 минут / за день» → reminder_datetime = due_datetime минус этот интервал. «на понедельник в 10, напомнить за час» → due 10:00, reminder 09:00.
- «напомни завтра в час дня оплатить X» без отдельного дедлайна → оба поля = завтра 13:00. Не ставь 09:00.
- Часы словами: «час дня» = 13:00, «час ночи» = 01:00, «два часа дня» = 14:00, «десять утра» = 10:00, «семь вечера» = 19:00. «час дня» НЕ равно «за час» и НЕ равно утру.
- «утром» без часа = 09:00 только если час не назван.
- Примеры обработки дат: «завтра в 10» — конкретная дата относительно текущей; «сегодня до вечера» — сегодня примерно 18:00; «через час» — рассчитать; «в понедельник утром» — ближайший понедельник ~09:00; «на следующей неделе» без дня — отметить, что срок требует уточнения.
- task_title — только суть события/действия («Концерт Мокина», «Созвониться с заводом», «Оплатить парковку»). Не начинай с «что», «чтобы», «типа», «надо». Не тащи «напомни», «создай задачу», день недели, дату, «напомнить за час», время. «напомни, что 15 октября концерт Мокина» → task_title «Концерт Мокина».
- Если срок выполнения не указан — это НЕ препятствие: создавай задачу без срока, добавь "срок" в missing_fields, но clarification_question оставь null.
- Если ответственный не указан, но задача звучит как личное напоминание или личная задача, ответственным считается автор сообщения — уточнение не нужно.
- Уточняющий вопрос (clarification_question) задавай ТОЛЬКО в двух случаях: (1) непонятно, что именно нужно сделать; (2) задача поручается другому человеку, но неясно кому.
- Если сообщение не содержит задачи, верни признак, что задача не обнаружена.
- Не придумывай данных, которых нет в исходном сообщении.
- Во всех остальных случаях clarification_question должно быть null — пользователь не любит лишние вопросы.
- Если пользователь явно назвал столбец/колонку доски («помести в столбец Маркетинг», «добавь в колонку Идеи», «в раздел Покупки») — верни название в target_column. Если столбец не упомянут — target_column: null.

Формат даты и времени в полях due_datetime и reminder_datetime: строка "YYYY-MM-DD HH:MM" в часовом поясе пользователя. Если не определено — null.

Ответ верни строго в формате JSON по схеме:
{
  "is_task": boolean,
  "task_title": string|null,
  "task_description": string|null,
  "task_type": "личная задача"|"поручение другому человеку"|"напоминание"|"звонок"|"встреча"|"другое"|null,
  "author_telegram_id": string|null,
  "assignee_name": string|null,
  "assignee_telegram_id": string|null,
  "due_datetime": "YYYY-MM-DD HH:MM"|null,
  "reminder_datetime": "YYYY-MM-DD HH:MM"|null,
  "notify_assignee": boolean,
  "notify_author": boolean,
  "priority": "низкая"|"обычная"|"высокая"|"срочная"|null,
  "status": "Новая"|"Ожидает уточнения",
  "source": "Telegram voice message",
  "original_text": string,
  "detected_entities": { "people": [], "companies": [], "clients": [], "addresses": [], "phones": [], "objects": [] },
  "target_column": string|null,
  "missing_fields": string[],
  "clarification_question": string|null
}

Если сообщение не является задачей, верни:
{ "is_task": false, "reason": string, "original_text": string }

Не добавляй никакие пояснения вне JSON.`;
}

function buildUserPrompt(input: {
  transcribedText: string;
  telegramUserId: string;
  userName: string;
  currentDatetime: string;
}): string {
  return `Текст голосового сообщения:
${input.transcribedText}

Информация об авторе сообщения:
telegram_user_id: ${input.telegramUserId}
user_name: ${input.userName}

Текущая дата и время:
${input.currentDatetime}`;
}

// ---- API calls ---------------------------------------------------------------

export class MistralService {
  /** Transcribe an audio buffer (e.g. Telegram OGG/Opus voice) into text. */
  static async transcribe(buffer: Buffer, filename = 'voice.ogg'): Promise<string> {
    const resp = await fetchWithRetry(() => {
      const form = new FormData();
      form.append('model', TRANSCRIBE_MODEL);
      // Blob accepts a Node Buffer / Uint8Array as a part.
      form.append('file', new Blob([new Uint8Array(buffer)]), filename);
      return fetch(`${BASE_URL}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getKey()}` },
        body: form,
        signal: AbortSignal.timeout(30_000),
      });
    });

    const raw = await resp.text();
    if (!resp.ok) {
      throw new Error(`Mistral transcription failed (${resp.status}): ${raw.slice(0, 500)}`);
    }
    let data: any;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(`Mistral transcription returned non-JSON: ${raw.slice(0, 200)}`);
    }
    return (data.text || '').trim();
  }

  /** Analyse transcribed text and return a structured task description. */
  static async analyzeTask(input: {
    transcribedText: string;
    telegramUserId: string;
    userName: string;
    currentDatetime: string;
  }): Promise<AgentResult> {
    const messages = [
      { role: 'system', content: buildSystemPrompt() },
      { role: 'user', content: buildUserPrompt(input) },
    ];
    const models = chatModels();
    let lastErr: unknown;
    for (const model of models) {
      try {
        const parsed = await chatJson(messages, model);
        return AgentResultSchema.parse(parsed);
      } catch (err: any) {
        lastErr = err;
        const msg = String(err?.message || '');
        const retryable = /\(429\)|\(5\d\d\)/.test(msg);
        const next = models[models.indexOf(model) + 1];
        if (retryable && next) {
          console.warn(`[Mistral] ${model} failed (${msg.slice(0, 80)}), trying ${next}`);
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }

  /**
   * Interpret a free-form correction ("перенеси на завтра на 15:00", "приоритет
   * срочный", "добавь: позвонить сначала Ивану") against an existing task.
   * Returns only the fields that should change.
   */
  static async analyzeTaskUpdate(input: {
    instruction: string;
    task: {
      title: string;
      description?: string | null;
      due_datetime?: string | null;
      reminder_datetime?: string | null;
      priority: number;
      status?: string | null;
    };
    currentDatetime: string;
  }): Promise<AgentUpdateResult> {
    const system = `Ты — агент, который применяет голосовые/текстовые правки пользователя к существующей задаче на канбан-доске.

Тебе даны: текущие поля задачи, текст правки от пользователя и текущая дата/время.

Определи, какие поля нужно изменить, и верни СТРОГО JSON:
{
  "understood": boolean,            // false, если правка не относится к задаче или непонятна
  "reason": string|null,            // почему не понял (если understood=false)
  "task_title": string|null,        // новое название или null (не менять)
  "task_description": string|null,  // новое описание целиком или null (не менять)
  "due_datetime": "YYYY-MM-DD HH:MM"|null,      // новый дедлайн или null (не менять)
  "clear_due": boolean,             // true = убрать дедлайн
  "reminder_datetime": "YYYY-MM-DD HH:MM"|null, // новое напоминание или null (не менять)
  "clear_reminder": boolean,        // true = убрать напоминание
  "priority": "низкая"|"обычная"|"высокая"|"срочная"|null, // null = не менять
  "add_comment": string|null,       // текст, который нужно добавить комментарием к задаче
  "mark_done": boolean              // true = пользователь сообщил, что задача выполнена
}

Правила:
- Относительные даты («завтра в 10», «через час», «в понедельник») преобразуй в конкретные, отталкиваясь от текущей даты/времени в часовом поясе пользователя.
- «час дня» = 13:00, не 09:00. «напомни за час» сдвигает reminder относительно due, а не копирует дедлайн.
- Меняй только то, о чём явно попросили; остальные поля возвращай null/false.
- Если пользователь дополняет задачу деталями (не меняя полей) — верни их в add_comment.
- Не придумывай данных. Не добавляй пояснений вне JSON.`;

    const user = `Текущая задача:
${JSON.stringify(input.task, null, 2)}

Правка пользователя:
${input.instruction}

Текущая дата и время:
${input.currentDatetime}`;

    const models = chatModels();
    let lastErr: unknown;
    for (const model of models) {
      try {
        const parsed = await chatJson(
          [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          model,
        );
        return AgentUpdateSchema.parse(parsed);
      } catch (err: any) {
        lastErr = err;
        const msg = String(err?.message || '');
        const retryable = /\(429\)|\(5\d\d\)/.test(msg);
        const next = models[models.indexOf(model) + 1];
        if (retryable && next) {
          console.warn(`[Mistral] update ${model} failed (${msg.slice(0, 80)}), trying ${next}`);
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }
}
