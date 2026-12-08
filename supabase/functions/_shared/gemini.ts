export class GenerationError extends Error {
  status: number
  retryAfterSeconds?: number
  dailyLimit?: boolean
  upstreamStatus?: number
  upstreamCode?: string
  constructor(status: number, message: string, retryAfterSeconds?: number, dailyLimit?: boolean) {
    super(message)
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
    this.dailyLimit = dailyLimit
  }
}

function upstreamError(status: number, payload: unknown) {
  const record = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const error = record(record(payload).error)
  const statuses = ['INVALID_ARGUMENT', 'UNAUTHENTICATED', 'PERMISSION_DENIED', 'NOT_FOUND',
    'FAILED_PRECONDITION', 'INTERNAL', 'UNAVAILABLE', 'DEADLINE_EXCEEDED']
  const code = typeof error.status === 'string' && statuses.includes(error.status) ? error.status : 'UNKNOWN'
  // Inspect provider details for classification only. Never echo arbitrary messages:
  // they can contain API keys, project identifiers, source text or request payloads.
  const message = typeof error.message === 'string' ? error.message : ''
  const details = Array.isArray(error.details) ? error.details : []
  const reasons = details.map(value => record(value).reason).filter(value => typeof value === 'string')
  let advice: string
  if (reasons.includes('API_KEY_INVALID') || /api.?key.{0,30}(not valid|invalid|expired)/i.test(message) || status === 401) {
    advice = 'Google rejected the API key. Check GEMINI_API_KEY in Supabase Edge Function secrets.'
  } else if (reasons.includes('API_KEY_HTTP_REFERRER_BLOCKED') || reasons.includes('API_KEY_IP_ADDRESS_BLOCKED') ||
    reasons.includes('API_KEY_SERVICE_BLOCKED')) {
    advice = 'The Google API key restrictions block this server request. Check its API and application restrictions.'
  } else if (reasons.includes('SERVICE_DISABLED')) {
    advice = 'The Gemini API is disabled for the key\'s Google project. Enable the Generative Language API for that project.'
  } else if (status === 404) {
    advice = 'The configured model is unavailable at this API endpoint. Check GEMINI_MODEL uses the exact model ID and is accessible to this project.'
  } else if (status === 400 && /schema|constraint|state space|nesting/i.test(message)) {
    advice = 'Google rejected the response schema. Deploy the latest generate-cards function with the simplified schema.'
  } else if (status === 400 && /max.?output.?tokens|output token/i.test(message)) {
    advice = 'Google rejected the output-token setting. Check the configured model supports the requested response budget.'
  } else if (status === 400 && /image|inline.?data|jpeg|mime.?type/i.test(message)) {
    advice = 'Google rejected the page image or image-input settings. Confirm the configured model supports image input and retry the page.'
  } else if (status === 403) {
    advice = 'Google denied this project access. Check API key restrictions, project access, and model availability.'
  } else if (status === 400 || status === 412) {
    advice = 'Google rejected the request parameters or project prerequisites. Check the model configuration and deployed function version.'
  } else if (status >= 500) {
    advice = 'The Gemini service is temporarily unavailable. Your saved progress is intact; retry later.'
  } else {
    advice = 'Google rejected the request. Check the model configuration and project access.'
  }
  const result = new GenerationError(502, `Gemini HTTP ${status} (${code}). ${advice}`)
  result.upstreamStatus = status
  result.upstreamCode = code
  return result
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
    const failure = upstreamError(response.status, await response.json().catch(() => null))
    console.warn('Gemini request rejected', { httpStatus: failure.upstreamStatus, code: failure.upstreamCode })
    throw failure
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
