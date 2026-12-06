export class GenerationError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export async function requestGemini(
  instruction: string,
  input: object,
  schema: object,
  maxOutputTokens: number,
  key: string,
  model: string,
  signal: AbortSignal,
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
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          maxOutputTokens,
        },
      }),
    },
  )
  if (response.status === 429) {
    const retry = response.headers.get('retry-after')
    throw new GenerationError(
      429,
      'Gemini quota reached. ' +
        (retry ? 'Retry after ' + retry + ' (Retry-After).' : 'Check your project quota before retrying.'),
    )
  }
  if (!response.ok) {
    throw new GenerationError(502, 'Gemini rejected the request. Check the configured key and model.')
  }
  const candidate = (await response.json()).candidates?.[0]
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
