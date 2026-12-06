import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
GlobalWorkerOptions.workerSrc = worker

export async function openPdf(file: File) {
  if (!/\.pdf$/i.test(file.name) || !file.size || file.size > 20 * 1024 * 1024) {
    throw Error('Choose a PDF no larger than 20 MiB.')
  }
  const data = await file.arrayBuffer()
  const hash = await crypto.subtle.digest('SHA-256', data)
  const fingerprint = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  const doc = await getDocument({
    data,
    isEvalSupported: false,
    cMapUrl: '/pdf-assets/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdf-assets/standard_fonts/',
  }).promise
  return { doc, fingerprint }
}

export type Batch = { page: number; text: string }
export async function extract(doc: PDFDocumentProxy, pages: number[], cancelled = () => false) {
  const batches: Batch[] = []
  for (const page of pages) {
    if (cancelled()) break
    const pdfPage = await doc.getPage(page)
    const content = await pdfPage.getTextContent()
    let text = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join(
      '',
    ).trim()
    while (text) {
      let cut = Math.min(text.length, 6000)
      if (cut < text.length) {
        const line = text.lastIndexOf('\n', cut)
        const word = text.lastIndexOf(' ', cut)
        if (line > 3000) cut = line
        else if (word > 3000) cut = word
      }
      batches.push({ page, text: text.slice(0, cut).trim() })
      text = text.slice(cut).trimStart()
    }
  }
  return batches
}
