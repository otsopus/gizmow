import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { pageBatch, textBatches, type Batch } from './pdfBatches.ts'
export type { Batch } from './pdfBatches.ts'
export { renderPage } from './pdfPageImage.ts'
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

export async function extract(doc: PDFDocumentProxy, pages: number[], cancelled = () => false, visual = false) {
  const batches: Batch[] = []
  for (const page of pages) {
    if (cancelled()) break
    const pdfPage = await doc.getPage(page)
    const content = await pdfPage.getTextContent()
    const text = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join(
      '',
    ).trim()
    batches.push(...(visual ? [pageBatch(page, text)] : textBatches(page, text)))
  }
  return batches
}
