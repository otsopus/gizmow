export const REQUEST_INTERVAL_MS = 6000

export class GenerationRequestError extends Error {
  status: number
  retryAfterSeconds?: number
  dailyLimit: boolean
  constructor(message: string, status: number, retryAfterSeconds?: number, dailyLimit = false) {
    super(message)
    this.status = status
    this.retryAfterSeconds = Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined
    this.dailyLimit = dailyLimit
  }
}

export async function waitForGeneration(ms: number, stopped: () => boolean) {
  const until = Date.now() + ms
  while (!stopped() && Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, Math.min(250, until - Date.now())))
  }
}

export async function runGeneration(options: {
  start: number; total: number; nextRequestAt: { current: number }
  stopped: () => boolean; send: (index: number) => Promise<void>
  status: (message: string) => void; saved: (index: number) => void
  now?: () => number; wait?: (ms: number) => Promise<void>; random?: () => number
}) {
  const now = options.now ?? Date.now
  const wait = options.wait ?? ((ms) => waitForGeneration(ms, options.stopped))
  for (let index = options.start; index < options.total && !options.stopped(); index++) {
    let retries = 0
    while (!options.stopped()) {
      const delay = Math.max(0, options.nextRequestAt.current - now())
      if (delay) {
        options.status(`Waiting ${Math.ceil(delay / 1000)} seconds before the next request…`)
        await wait(delay)
      }
      if (options.stopped()) return
      options.nextRequestAt.current = now() + REQUEST_INTERVAL_MS
      options.status(`Generating ${index + 1} of ${options.total}…`)
      try {
        await options.send(index)
        options.saved(index)
        break
      } catch (error) {
        if (!(error instanceof GenerationRequestError) || error.status !== 429 || error.dailyLimit || retries >= 3) throw error
        const seconds = Math.max(error.retryAfterSeconds ?? 0, 15 * 2 ** retries)
        // Long provider waits are left resumable instead of keeping the tab busy for hours.
        if (seconds > 120) throw error
        const jitter = Math.floor((options.random ?? Math.random)() * 1000)
        options.nextRequestAt.current = now() + seconds * 1000 + jitter
        options.status(`Gemini is busy. Retrying in ${Math.ceil(seconds)} seconds (${++retries}/3)…`)
        await wait(seconds * 1000 + jitter)
      }
    }
  }
}
