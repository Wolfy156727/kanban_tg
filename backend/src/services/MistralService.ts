import { z } from 'zod';

/**
 * Thin client over the Mistral API used for:
 *   1. Voice -> text transcription (Voxtral audio model)
 *   2. Text -> structured task analysis (chat completions, JSON mode)
 *
 * Configuration is read from the environment so the same Mistral key that is
 * already used elsewhere on the server can be reused:
 *   MISTRAL_API_KEY            - required for live calls
 *   MISTRAL_MODEL              - chat model for analysis (default mistral-medium-latest)
 *   MISTRAL_TRANSCRIBE_MODEL   - audio model (default voxtral-mini-latest)
 *   MISTRAL_BASE_URL           - API base (default https://api.mistral.ai/v1)
 */

const BASE_URL = (process.env.MISTRAL_BASE_URL || 'https://api.mistral.ai/v1').replace(/\/$/, '');
const CHAT_MODEL = process.env.MISTRAL_MODEL || 'mistral-medium-latest';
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

/**
 * Retries a request builder on network/timeout errors. The builder is called
 * fresh each attempt so a new AbortSignal (and request body) is used per try.
 * HTTP error statuses are NOT retried here — only thrown (network) errors.
 */
async function fetchWithRetry(makeReq: () => Promise<Response>, attempts = 3): Promise<Response> {
  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await makeReq();
    } catch (err: any) {
      lastErr = err;
      console.error(`[Mistral] request attempt ${i}/${attempts} failed: ${err?.name} ${err?.message}`);
      if (i < attempts) await new Promise((r) => setTimeout(r, 400 * i));
    }
  }
  throw lastErr;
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
  missing_fields: z.array(z.string()).nullish(),
  clarification_question: z.string().nullish(),
});

export type AgentResult = z.infer<typeof AgentResultSchema>;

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
- Примеры обработки дат: «завтра в 10» — конкретная дата относительно текущей; «сегодня до вечера» — сегодня примерно 18:00; «через час» — рассчитать; «в понедельник утром» — ближайший понедельник ~09:00; «на следующей неделе» без дня — отметить, что срок требует уточнения.
- Если срок выполнения не указан, укажи, что требуется уточнение срока.
- Если ответственный не указан, но задача звучит как личное напоминание, ответственным считается автор сообщения.
- Если ответственный не указан и задача не является личным напоминанием, запроси уточнение ответственного.
- Если сообщение не содержит задачи, верни признак, что задача не обнаружена.
- Не придумывай данных, которых нет в исходном сообщении.
- Если дата, срок или исполнитель не определены — укажи это в missing_fields и сформируй clarification_question.
- Если задачу можно создать без уточнений, поле clarification_question должно быть null.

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
    const payload = JSON.stringify({
      model: CHAT_MODEL,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: buildSystemPrompt() },
        { role: 'user', content: buildUserPrompt(input) },
      ],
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

    let parsed: any;
    try {
      parsed = typeof content === 'string' ? JSON.parse(content) : content;
    } catch {
      // Some models wrap JSON in ```json fences — strip and retry.
      const cleaned = String(content)
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/i, '')
        .trim();
      parsed = JSON.parse(cleaned);
    }

    return AgentResultSchema.parse(parsed);
  }
}
