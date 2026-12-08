import { useEffect, useRef, useState } from 'react'
import type { Deck } from './model'
import { lectures, sampleCards } from './samples'
import { useDeckSave } from './workspaceState'

// Only existing sample decks use this compatibility path. New imports use Gemini.
export function SampleGeneration({ deck }: { deck: Deck }) {
  const pending = useRef(false)
  const [running, setRunning] = useState(new URLSearchParams(location.search).has('generate'))
  const save = useDeckSave(deck.id)
  const run = deck.generation && 'sample' in deck.generation ? deck.generation : null
  const done = run?.completed ?? 0
  const partial = !!run && done < deck.pages.length
  useEffect(() => {
    if (!running || !partial || !run) return
    history.replaceState(null, '', location.pathname)
    const timer = setTimeout(async () => {
      if (pending.current) return
      pending.current = true
      const ok = await save(current => {
        if (!current.generation || !('sample' in current.generation) || current.generation.completed !== done) return
        const sampleId = current.generation.sample
        const sample = lectures.find(l => l.id === sampleId)!
        current.cards.push(...sampleCards(sample, current.pages[done]))
        current.generation.completed++
      })
      pending.current = false
      if (!ok) setRunning(false)
    }, 450)
    return () => clearTimeout(timer)
  }, [running, partial, done, run, save])
  if (!partial) return null
  return <div className="notice"><p role="status"><b>{running ? 'Generating sample cards' : 'Sample import paused'}</b> · {done} of {deck.pages.length} pages processed · {deck.cards.length} cards saved</p>
    <button className="secondary" onClick={() => setRunning(!running)}>{running ? 'Pause' : 'Resume import'}</button></div>
}
