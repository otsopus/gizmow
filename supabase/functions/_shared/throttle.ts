import { GenerationError, type Usage } from './gemini.ts'

type Rpc = (name: string, args: object) => Promise<unknown>

export async function withGeminiSlot<T>(rpc: Rpc, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  // Database reservations coordinate all function instances, users and tabs.
  while (true) {
    signal.throwIfAborted()
    const slot = await rpc('reserve_gemini_request', {}) as { wait_seconds?: number; daily_limit?: boolean }
    if (!slot || typeof slot.wait_seconds !== 'number' || !Number.isFinite(slot.wait_seconds) || slot.wait_seconds < 0) {
      throw new GenerationError(503, 'Apply the visual-generation migration before generating cards.')
    }
    if (slot.daily_limit) {
      throw new GenerationError(429, 'The app reached its daily request allowance. Your progress is saved; resume after the quota resets.', slot.wait_seconds, true)
    }
    if (!slot.wait_seconds) break
    if (slot.wait_seconds > 15) {
      throw new GenerationError(429, `Requests are cooling down. Retry after ${slot.wait_seconds} seconds.`, slot.wait_seconds, false)
    }
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason) }
      const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, slot.wait_seconds! * 1000)
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
    })
  }
  signal.throwIfAborted()
  try {
    return await work()
  } catch (error) {
    if (error instanceof GenerationError && error.status === 429) {
      await rpc('cooldown_gemini_requests', { seconds_arg: error.dailyLimit ? 86400 : error.retryAfterSeconds ?? 30, daily_arg: error.dailyLimit === true }).catch(() => {})
    }
    throw error
  }
}

export function usageRecorder(rpc: Rpc, report: (usage: Usage) => void) {
  return async (usage: Usage) => {
    report(usage)
    // Usage reporting must not discard an otherwise successful page.
    await rpc('record_gemini_usage', { input_arg: usage.inputTokens, output_arg: usage.outputTokens }).catch(() => {})
  }
}
