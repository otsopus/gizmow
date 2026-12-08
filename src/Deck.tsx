import { useRef, useState } from 'react'
import { eligible, newCard, reviewed, validChoices, type Card, type Deck } from './model'
import { supabase } from './utils/supabase'
import { navigate } from './navigation'
import { SampleGeneration } from './SampleGeneration'
import { GeminiGeneration } from './PdfImport'
import { editDeck, useDeckSave, useWorkspace } from './workspaceState'

function Evidence({ card }: { card: Card }) {
  if (!card.evidence) return null
  return <details><summary>Source evidence{card.evidence.basis === 'visual' ? ' (visual interpretation)' : ''}</summary>
    <p>{card.evidence.fact}</p><blockquote>{card.evidence.quote}</blockquote>
    <p className="muted">Page {card.pages.join(', ')} · {card.evidence.location}</p>
    {card.needsReview && <p className="notice">Check this card's source, answer, and choices against the original PDF before using it in quizzes.</p>}
  </details>
}

function CardEditor({ deck, initial, adding, close }: { deck: Deck, initial: Card, adding: boolean, close: () => void }) {
  const save = useDeckSave(deck.id)
  const [prompt, setPrompt] = useState(initial.prompt)
  const [answer, setAnswer] = useState(initial.answer)
  const [wrong, setWrong] = useState([...initial.wrong])
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [suggesting, setSuggesting] = useState(false)
  const [candidates, setCandidates] = useState<string[]>([])
  const version = useRef(0)
  const review = !adding && (initial.needsReview || prompt.trim() !== initial.prompt || answer.trim() !== initial.answer)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const options = wrong.map(s => s.trim())
    const words = [answer, ...options.filter(Boolean)].map(s => s.trim().toLowerCase())
    if (!prompt.trim() || !answer.trim()) { setError('Enter both a prompt and a correct answer.'); return }
    if (new Set(words).size !== words.length) { setError('Each choice must differ from the correct answer and the other choices.'); return }
    if (await save(d => {
      const card = adding ? initial : d.cards.find(c => c.id === initial.id)
      if (!card) throw new Error('This card has been removed.')
      Object.assign(card, { prompt: prompt.trim(), answer: answer.trim(), wrong: options, needsReview: review && !confirmed })
      if (adding) d.cards.push(card)
    })) close()
  }
  async function suggest() {
    const requested = ++version.current
    setSuggesting(true)
    setCandidates([])
    setError('')
    try {
      const { data, error } = await supabase!.functions.invoke('suggest-distractors', { body: { prompt, answer } })
      if (error) {
        const detail = error.context instanceof Response ? await error.context.json().catch(() => null) : null
        throw Error(detail?.error || 'Could not get suggestions. Check the function deployment and your connection.')
      }
      if (!Array.isArray(data?.choices) || !data.choices.every((v: unknown) => typeof v === 'string') ||
        !validChoices(answer, data.choices)) throw Error('Gemini returned invalid choices. Please retry.')
      if (version.current === requested) setCandidates(data.choices)
    } catch (e) {
      if (version.current === requested) setError(e instanceof Error ? e.message : 'Could not get suggestions.')
    } finally { setSuggesting(false) }
  }
  return <form className="panel stack editor" onSubmit={submit} onChangeCapture={() => {
    version.current++
    setCandidates([])
  }}><h2>{adding ? 'Add flashcard' : 'Edit flashcard'}</h2>
    <Evidence card={initial}/>
    <label>Prompt<textarea autoFocus required value={prompt} onChange={e => { setPrompt(e.target.value); setConfirmed(false) }}/></label>
    <label>Correct answer<input required value={answer} onChange={e => { setAnswer(e.target.value); setConfirmed(false) }}/></label>
    <fieldset className="stack"><legend>Wrong choices</legend><p className="muted">Add three distinct choices to use this card in quizzes.</p>
      {wrong.map((word, i) => <label key={i}>Choice {i + 1}<input value={word} onChange={e => { setWrong(wrong.map((v, j) => j === i ? e.target.value : v)); setConfirmed(false) }}/></label>)}
      <div><button className="secondary" type="button" disabled={suggesting || !answer.trim() || !prompt.trim()} onClick={suggest}>
        {suggesting ? 'Getting suggestions…' : 'Suggest choices with Gemini'}
      </button></div>
      {candidates.length > 0 && <section aria-label="Suggested wrong choices"><ul>{candidates.map(choice => <li key={choice}>{choice}</li>)}</ul>
        <button type="button" className="secondary" onClick={() => {
          setWrong(candidates); setConfirmed(false); setCandidates([])
        }}>Use these three choices</button>
      </section>}
    </fieldset>
    {review && <label className="check"><input type="checkbox" checked={confirmed} disabled={!validChoices(answer, wrong)} onChange={e => setConfirmed(e.target.checked)}/>{initial.evidence ? 'I checked the source interpretation and all answer choices' : 'I reviewed the choices for this wording'}</label>}
    {error && <p role="alert">{error}</p>}
    <div className="actions"><button className="button">Save card</button><button className="secondary" type="button" onClick={close}>Cancel</button></div>
  </form>
}
export function DeckScreen({ deck }: { deck: Deck }) {
  const { data, save } = useWorkspace()
  const [editor, setEditor] = useState<{ card: Card, adding: boolean } | null>(null)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(deck.title)
  const [folder, setFolder] = useState(deck.folder ?? '')
  const path = '/decks/' + deck.id
  const close = () => setEditor(null)
  async function removeDeck() {
    if (!confirm('Delete this deck, its cards, study progress, and quiz history?')) return
    if (await save(s => {
      s.decks = s.decks.filter(d => d.id !== deck.id)
      s.attempts = s.attempts.filter(a => a.deckId !== deck.id)
      s.quizzes = s.quizzes.filter(q => q.deckId !== deck.id)
    })) navigate('/library', true)
  }
  return <><a className="back" href="/library">← Library</a><div className="work-heading"><div>
    <p className="eyeline">{data.folders.find(f => f.id === deck.folder)?.name ?? 'Unfiled'}</p><h1>{deck.title}</h1>
    <p className="muted">{deck.cards.length} cards · {reviewed(deck)} reviewed · {deck.cards.filter(eligible).length} quiz-ready</p>
    {deck.filename && <p className="muted">{deck.generation && 'sample' in deck.generation ? 'Sample source · ' : ''}{deck.filename} · pp. {deck.pages.join(', ')}</p>}
    </div><button className="secondary" onClick={() => { setTitle(deck.title); setFolder(deck.folder ?? ''); setEditing(!editing) }}>Manage deck</button></div>
    {editing && <form className="panel stack" onSubmit={async e => {
      e.preventDefault()
      if (title.trim() && await save(s => { const d = editDeck(s, deck.id); d.title = title.trim(); d.folder = s.folders.some(f => f.id === folder) ? folder : null })) setEditing(false)
    }}><label>Deck title<input required value={title} maxLength={160} onChange={e => setTitle(e.target.value)}/></label>
      <label>Folder<select value={folder} onChange={e => setFolder(e.target.value)}><option value="">Unfiled</option>{data.folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      <div className="actions"><button className="button">Save changes</button><button type="button" className="secondary" onClick={() => setEditing(false)}>Cancel</button><button type="button" className="danger" onClick={removeDeck}>Delete deck</button></div></form>}
    {deck.generation && 'kind' in deck.generation ? <GeminiGeneration key={deck.id} deck={deck} run={deck.generation}/> : <SampleGeneration deck={deck}/>}
    <div className="actions mode-links"><a className="button" href={path + '/study'}>Study cards</a><a className="secondary" href={path + '/quiz'}>Take a quiz</a><a className="secondary" href={path + '/history'}>Quiz history</a></div>
    <div className="section-row"><h2>Flashcards</h2><button className="secondary" onClick={() => setEditor({ card: newCard(), adding: true })}>+ Add card</button></div>
    {editor?.adding && <CardEditor key={editor.card.id} deck={deck} initial={editor.card} adding close={close}/>}
    {!deck.cards.length && <p className="empty">Add your first flashcard to start studying.</p>}
    <div className="stack">{deck.cards.map((card, i) => editor && editor.card.id === card.id ?
      <CardEditor key={card.id} deck={deck} initial={editor.card} adding={false} close={close}/> :
      <article className="panel card-row" key={card.id}><div><small>Card {i + 1}{card.pages.length ? ' · p. ' + card.pages.join(', ') : ''}{card.difficult ? ' · Difficult' : ''}{!eligible(card) ? card.needsReview ? card.evidence ? ' · Source and choices need review' : ' · Choices need review' : ' · Flashcard only' : ''}</small>
        <h3>{card.prompt}</h3><p>{card.answer}</p><Evidence card={card}/></div><div className="actions">
          <button className="secondary" onClick={() => setEditor({ card, adding: false })}>Edit</button>
          <button className="text-action" onClick={() => {
            if (confirm('Delete this flashcard and its study progress? Completed quizzes keep their original questions.')) save(s => {
              const d = editDeck(s, deck.id); d.cards = d.cards.filter(c => c.id !== card.id)
            })
          }}>Delete</button></div></article>)}</div>
  </>
}
