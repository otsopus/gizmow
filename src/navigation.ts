import { useEffect, useState } from 'react'

export function navigate(to: string, replace = false) {
  if (replace) history.replaceState(null, '', to)
  else history.pushState(null, '', to)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
export function useLocation() {
  const current = () => location.pathname + location.search
  const [path, setPath] = useState(current)
  useEffect(() => {
    const sync = () => setPath(current())
    const click = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest('a') : null
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute('download')) return
      if (a.origin !== location.origin || a.hash) return
      e.preventDefault()
      navigate(a.pathname + a.search)
    }
    window.addEventListener('popstate', sync)
    document.addEventListener('click', click)
    return () => { window.removeEventListener('popstate', sync); document.removeEventListener('click', click) }
  }, [])
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }) }, [path])
  return path
}
