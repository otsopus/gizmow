export class GenerationError extends Error {
  status: number
  retryAfterSeconds?: number
  dailyLimit?: boolean
  constructor(status: number, message: string, retryAfterSeconds?: number, dailyLimit?: boolean) {
    super(message)
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
    this.dailyLimit = dailyLimit
  }
}
export type PageImage = { mimeType: 'image/jpeg'; data: string }
export type Usage = { inputTokens: number; outputTokens: number; totalTokens: number }
export type GeminiOptions = { image?: PageImage; onUsage?: (usage: Usage) => Promise<void> }
export async function requestGemini(
  instruction: string,
  input: object,
  schema: object,
  maxOutputTokens: number,
  key: string,
  model: string,
  signal: AbortSignal,
  options: GeminiOptions = {},
): Promise<unknown> {
  const response = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) +
      ':generateContent',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instruction }] },
        contents: [{ role: 'user', parts: [
          { text: JSON.stringify(input) },
          ...(options.image ? [{ inlineData: { mimeType: options.image.mimeType, data: options.image.data } }] : []),
        ] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          maxOutputTokens,
        },
      }),
    },
  )
  if (response.status === 429) {
    const detail = await response.json().catch(() => ({}))
    const details = Array.isArray(detail?.error?.details) ? detail.error.details : []
    const daily = details.some((d: { violations?: { quotaId?: string; quotaMetric?: string }[] } | null) =>
      Array.isArray(d?.violations) && d.violations.some((v) => v && /per.?day|daily/i.test((v.quotaId ?? '') + (v.quotaMetric ?? ''))))
    const header = response.headers.get('retry-after')
    const headerSeconds = header ? (/^\d+(\.\d+)?$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000) : 0
    const retryInfo = details.find((d: { retryDelay?: string } | null) => typeof d?.retryDelay === 'string')?.retryDelay
    const delaySeconds = typeof retryInfo === 'string' && /^\d+(\.\d+)?s$/.test(retryInfo) ? Number(retryInfo.slice(0, -1)) : 0
    const retry = Math.min(86400, Math.max(6, Math.ceil(
      Number.isFinite(headerSeconds) && headerSeconds > 0 ? headerSeconds : delaySeconds || 30,
    )))
    throw new GenerationError(
      429,
      daily ? 'Gemini daily quota reached. Your progress is saved; resume after the quota resets.' :
        `Gemini is temporarily limiting requests. Retry after ${retry} seconds.`,
      retry,
      daily,
    )
  }
  if (!response.ok) {
    throw new GenerationError(502, 'Gemini rejected the request. Check the configured key and model.')
  }
  const payload = await response.json()
  const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
  if (options.onUsage) await options.onUsage({
    inputTokens: count(payload.usageMetadata?.promptTokenCount),
    outputTokens: count(payload.usageMetadata?.candidatesTokenCount) + count(payload.usageMetadata?.thoughtsTokenCount),
    totalTokens: count(payload.usageMetadata?.totalTokenCount),
  })
  const candidate = payload.candidates?.[0]
  if (candidate?.finishReason !== 'STOP') {
    throw new GenerationError(422, 'Gemini did not finish its response. Please retry.')
  }
  let raw: unknown
  try {
    raw = JSON.parse(
      candidate.content.parts.filter((p: { thought?: boolean }) => !p.thought).map((p: { text: string }) =>
        p.text
      ).join(''),
    )
  } catch {
    throw new GenerationError(422, 'Gemini returned incomplete JSON.')
  }
  return raw
}
export function phrase(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) {
    throw new GenerationError(422, 'Gemini returned an invalid card.')
  }
  return value.trim().replace(/\s+/g, ' ')
}

export function validateWrongChoices(raw: unknown, answer: string): string[] {
  if (!Array.isArray(raw) || raw.length !== 3) {
    throw new GenerationError(422, 'Gemini must supply three wrong choices.')
  }
  const choices = raw.map(phrase)
  const normalized = [phrase(answer), ...choices].map((value) => value.normalize('NFKC').toLowerCase())
  if (new Set(normalized).size !== 4) {
    throw new GenerationError(422, 'Gemini supplied repeated choices or the correct answer.')
  }
  return choices
}
