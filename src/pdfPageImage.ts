import type { PDFDocumentProxy } from 'pdfjs-dist'

export async function renderPage(doc: PDFDocumentProxy, page: number, makeCanvas = () => document.createElement('canvas')) {
  const pdfPage = await doc.getPage(page)
  const size = pdfPage.getViewport({ scale: 1 })
  const viewport = pdfPage.getViewport({ scale: Math.min(2, 2200 / Math.max(size.width, size.height)) })
  const canvas = makeCanvas()
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  try {
    const context = canvas.getContext('2d')
    if (!context) throw Error('Could not prepare a page image. Try another browser.')
    await pdfPage.render({ canvasContext: context, viewport, background: '#ffffff' }).promise
    const data = canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
    if (!data || data.length > 2800000) {
      throw Error(`Page ${page} is too detailed to send safely. Export it as a smaller PDF and import again.`)
    }
    return { mimeType: 'image/jpeg' as const, data }
  } finally {
    canvas.width = canvas.height = 0
    pdfPage.cleanup()
  }
}
