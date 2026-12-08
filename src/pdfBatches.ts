export type Batch = { page: number; text: string }
export const PAGE_TEXT_LIMIT = 32000

// Keep the original chunking stable so interrupted text-only imports can resume.
export function textBatches(page: number, source: string): Batch[] {
  const batches: Batch[] = []
  let text = source.trim()
  while (text) {
    let cut = Math.min(text.length, 6000)
    if (cut < text.length) {
      const line = text.lastIndexOf('\n', cut), word = text.lastIndexOf(' ', cut)
      if (line > 3000) cut = line
      else if (word > 3000) cut = word
    }
    batches.push({ page, text: text.slice(0, cut).trim() })
    text = text.slice(cut).trimStart()
  }
  return batches
}

export function pageBatch(page: number, text: string): Batch {
  // The full page image is still sent when its supplementary text is truncated.
  return { page, text: text.trim().slice(0, PAGE_TEXT_LIMIT) }
}
