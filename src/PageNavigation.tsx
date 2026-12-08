import { useEffect, useState } from 'react'

export function PageNavigation({ page, total, onPageChange }: {
  page: number
  total: number
  onPageChange: (page: number) => void
}) {
  const [draft, setDraft] = useState(String(page))
  useEffect(() => { setDraft(String(page)) }, [page, total])

  function goToPage(next: number) {
    setDraft(String(next))
    onPageChange(next)
  }

  function commit() {
    const value = Number(draft)
    goToPage(draft.trim() && Number.isInteger(value) ? Math.max(1, Math.min(total, value)) : page)
  }

  return <nav className="page-navigation" aria-label="Preview pages">
    <button type="button" className="secondary" disabled={page === 1} onClick={() => goToPage(page - 1)}>
      <span aria-hidden="true">←</span> Previous page
    </button>
    <label className="page-navigation-position">
      Page
      <input
        type="number"
        aria-label="Preview page number"
        title="Type a page number and press Enter or leave the field to jump"
        min={1}
        max={total}
        step={1}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
      />
      <span>of {total}</span>
    </label>
    <button type="button" className="secondary" disabled={page === total} onClick={() => goToPage(page + 1)}>
      Next page <span aria-hidden="true">→</span>
    </button>
  </nav>
}
