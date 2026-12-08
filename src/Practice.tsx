import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { beginQuiz, displayTime, eligible, retryCards, score, shuffled, type Attempt, type Deck, type Quiz } from './model'
import { navigate } from './navigation'
import { editDeck, useWorkspace } from './workspaceState'

function DeckLink({ deck }: { deck: Deck }) {
  return <a className="back" href={'/decks/' + deck.id}>← {deck.title}</a>
}
const modeName = (mode: Quiz['mode']) => mode === 'exam' ? 'Exam mode' : 'Immediate feedback'

export function Study({ deck }: { deck: Deck }) {
  const { recordStudy } = useWorkspace()
  const recording = useRef(false)
  const [onlyHard, setOnlyHard] = useState(false)
  const [order, setOrder] = useState(deck.cards)
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [finished, setFinished] = useState(false)
  const [seen, setSeen] = useState<string[]>([])
  const card = order[index]
  const live = deck.cards.find(c => c.id === card?.id)
  function start(hard: boolean, shuffle: boolean) {
    if (recording.current) return
    const cards = deck.cards.filter(c => !hard || c.difficult)
    setOnlyHard(hard); setOrder(shuffle ? shuffled(cards) : cards); setIndex(0); setRevealed(false); setFinished(false); setSeen([])
  }
  async function changeCard(flag?: boolean) {
    if (recording.current || !live) return false
    recording.current = true
    try {
      const now = new Date().toISOString()
      return await recordStudy(flag === undefined
        ? {card: live.id, kind: 'review', first: now, last: now}
        : {card: live.id, kind: 'flag', difficult: flag})
    } finally { recording.current = false }
  }
  async function flip() {
    if (!revealed && live) {
      if (!await changeCard()) return
      setSeen(ids => ids.includes(card.id) ? ids : [...ids, card.id])
    }
    setRevealed(!revealed)
  }
  function move(i: number) { if (recording.current) return; setIndex(i); setRevealed(false) }
  return <section className="practice"><DeckLink deck={deck}/><h1>Study cards<span>.</span></h1>
    <div className="actions practice-options"><label>Study set<select value={onlyHard ? 'hard' : 'all'} onChange={e => start(e.target.value === 'hard', false)}><option value="all">All cards</option><option value="hard">Difficult cards</option></select></label>
      <button className="secondary" onClick={() => start(onlyHard, true)}>Shuffle &amp; restart</button></div>
    {!card ? <p className="empty">{onlyHard ? 'No difficult cards yet. Mark a card difficult while studying the full deck.' : 'Add a flashcard to this deck to start studying.'}</p> :
      finished ? <div className="panel stack"><h2>Session complete</h2><p>You revealed {seen.length} of {order.length} cards in this session.</p><div className="actions"><button className="button" onClick={() => start(onlyHard, false)}>Study again</button><a className="secondary" href={'/decks/' + deck.id + '/quiz'}>Take a quiz</a></div></div> :
      <><button className={'flashcard study-card' + (revealed ? ' answer' : '')} onClick={flip}>
        <span className="card-inner"><span className="card-top"><span className="card-type">{revealed ? 'ANSWER' : 'QUESTION'}</span><span>{index + 1} / {order.length}</span></span>
        <strong className="card-text">{revealed ? card.answer : card.prompt}</strong><span className="flip-hint">{revealed ? 'Show question' : 'Reveal answer'}</span></span></button>
        <div className="section-row"><button className="secondary" disabled={!live} aria-pressed={live?.difficult ?? false} onClick={() => changeCard(!live?.difficult)}>{live?.difficult ? '★ Difficult' : '☆ Mark difficult'}</button>
          <div className="actions"><button className="secondary" disabled={!index} onClick={() => move(index - 1)}>Previous</button><button className="button" onClick={() => index + 1 === order.length ? setFinished(true) : move(index + 1)}>{index + 1 === order.length ? 'Finish study' : 'Next'}</button></div></div>
        <p className="muted">{seen.length} revealed this session{card.pages.length ? ' · Source p. ' + card.pages.join(', ') : ''}</p></>}
  </section>
}
function QuizSetup({ deck }: { deck: Deck }) {
  const { saveDevice: save } = useWorkspace()
  const [hard, setHard] = useState(false)
  const [mode, setMode] = useState<Quiz['mode']>('feedback')
  const cards = deck.cards.filter(c => eligible(c) && (!hard || c.difficult))
  const [count, setCount] = useState(String(Math.min(cards.length, 10)))
  const invalid = !Number.isInteger(+count) || +count < 1 || +count > cards.length
  return <form className="panel stack" onSubmit={e => {
    e.preventDefault()
    if (!invalid) save(s => {
      if (s.quizzes.some(q => q.deckId === deck.id)) return
      const current = editDeck(s, deck.id).cards.filter(c => eligible(c) && (!hard || c.difficult))
      s.quizzes.push(beginQuiz(deck.id, current, +count, mode))
    })
  }}><h2>Set up your quiz</h2><label>Question pool<select value={hard ? 'hard' : 'all'} onChange={e => {
    const next = e.target.value === 'hard'; setHard(next); setCount(String(Math.min(10, deck.cards.filter(c => eligible(c) && (!next || c.difficult)).length)))
  }}><option value="all">All quiz-ready cards</option><option value="hard">Difficult cards only</option></select></label>
    <label>Question count ({cards.length} available)<input type="number" min="1" max={cards.length} required value={count} onChange={e => setCount(e.target.value)}/></label>
    <label>Quiz mode<select value={mode} onChange={e => setMode(e.target.value as Quiz['mode'])}><option value="feedback">Immediate feedback</option><option value="exam">Exam mode</option></select></label>
    <p className="muted">{mode === 'exam' ? 'Revisit answers before submitting. Unanswered questions count as incorrect.' : 'Choose an answer to see the correction, then continue automatically after two seconds.'}</p>
    {!cards.length && <p>No eligible cards in this group. Each question needs three reviewed wrong choices.</p>}
    <div><button className="button" disabled={invalid}>Start quiz</button></div>
  </form>
}
function ActiveQuiz({ quiz }: { quiz: Quiz }) {
  const { saveDevice: save, finishQuiz } = useWorkspace()
  const [submitting, setSubmitting] = useState(false)
  const [advanceFailed, setAdvanceFailed] = useState(false)
  const question = quiz.questions[quiz.index]
  const feedback = quiz.mode === 'feedback'
  const locked = feedback && question.selected !== null
  const last = quiz.index === quiz.questions.length - 1
  function update(change: (q: Quiz) => void) {
    return save(s => {
      const draft = s.quizzes.find(q => q.id === quiz.id)
      if (!draft) throw new Error('This attempt has already ended.')
      change(draft)
    })
  }
  function move(to: number) { return update(q => { q.index = to }) }
  async function finish() {
    if (submitting) return false
    const left = quiz.questions.filter(q => q.selected === null).length
    if (left && !confirm(`Submit with ${left} unanswered question(s)? They will count as incorrect.`)) return false
    setSubmitting(true)
    if (await finishQuiz(quiz.id)) {
      navigate('/attempts/' + quiz.id, true)
      return true
    }
    setSubmitting(false)
    return false
  }
  async function advance() {
    setAdvanceFailed(false)
    if (!(last ? await finish() : move(quiz.index + 1))) setAdvanceFailed(true)
  }
  const autoAdvance = useEffectEvent(advance)
  useEffect(() => {
    if (!locked) return
    const timer = window.setTimeout(() => { void autoAdvance() }, 2000)
    return () => window.clearTimeout(timer)
  }, [locked, quiz.id, quiz.index])
  return <section className="panel stack" inert={submitting} aria-busy={submitting}><p className="eyeline">{modeName(quiz.mode)} · Question {quiz.index + 1} of {quiz.questions.length}</p><h2>{question.prompt}</h2>
    <div className="stack choices">{question.choices.map(choice => <button className="secondary" aria-pressed={question.selected === choice} disabled={locked}
      data-result={locked ? choiceResult(choice, question.answer, question.selected) : undefined}
      key={choice} onClick={() => update(q => {
        if (!feedback || q.questions[quiz.index].selected === null) q.questions[quiz.index].selected = choice
      })}>{choice}{locked && (question.answer === choice ? ' ✓' : question.selected === choice ? ' ✕' : '')}</button>)}</div>
    {locked && <p role="status">{question.selected === question.answer ? 'Correct!' : 'Correct answer: ' + question.answer}</p>}
    <div className="actions">{!feedback && <button className="secondary" disabled={!quiz.index} onClick={() => move(quiz.index - 1)}>Previous</button>}
      {!feedback && (last ? <button className="button" onClick={finish}>Submit quiz</button> : <button className="button" onClick={() => move(quiz.index + 1)}>Next question</button>)}
      {feedback && advanceFailed && <button className="button" onClick={advance}>Retry saving and continue</button>}
      <button className="text-action" onClick={() => {
        if (confirm('Discard this unfinished quiz?')) save(s => { s.quizzes = s.quizzes.filter(q => q.id !== quiz.id) })
      }}>Discard quiz</button></div>
  </section>
}
export function QuizScreen({ deck }: { deck: Deck }) {
  const { data } = useWorkspace()
  const quiz = data.quizzes.find(q => q.deckId === deck.id)
  return <section className="practice"><DeckLink deck={deck}/><h1>Practice quiz<span>.</span></h1>{quiz ? <ActiveQuiz key={quiz.id + '/' + quiz.index} quiz={quiz}/> : <QuizSetup deck={deck}/>}</section>
}
export function History({ deck }: { deck: Deck }) {
  const { data } = useWorkspace()
  const attempts = data.attempts.filter(a => a.deckId === deck.id).sort((a, b) => b.completed.localeCompare(a.completed))
  return <><DeckLink deck={deck}/><h1>Quiz history<span>.</span></h1><div className="stack">{attempts.map(a => <a className="panel card-row" key={a.id} href={'/attempts/' + a.id}><div><h3>{modeName(a.mode)}</h3><p>{displayTime(a.completed)}</p></div><strong>{a.score ?? score(a)} / {a.questions.length} →</strong></a>)}
    {!attempts.length && <div className="panel stack"><h2>No completed quizzes yet</h2><div><a className="button" href={'/decks/' + deck.id + '/quiz'}>Take a quiz</a></div></div>}</div></>
}
export function Result({ attempt, deck }: { attempt: Attempt, deck: Deck }) {
  const { saveDevice: save } = useWorkspace()
  const points = attempt.score ?? score(attempt), total = attempt.questions.length
  const { cards, skipped } = retryCards(deck, attempt)
  function retry() {
    if (save(s => {
      const current = retryCards(editDeck(s, deck.id), attempt).cards
      if (s.quizzes.some(q => q.deckId === deck.id) && !confirm('Replace the unfinished quiz in this deck with this retry?')) throw new Error('The unfinished quiz was kept.')
      const next = beginQuiz(deck.id, current, current.length, attempt.mode, attempt.id)
      s.quizzes = [...s.quizzes.filter(q => q.deckId !== deck.id), next]
    })) navigate('/decks/' + deck.id + '/quiz')
  }
  return <><a className="back" href={'/decks/' + deck.id + '/history'}>← Quiz history</a><h1>Quiz results<span>.</span></h1>
    <div className="panel result-summary"><div><p className="eyeline">{deck.title} · {modeName(attempt.mode)}</p><h2>{points} / {total} correct · {Math.round(points / total * 100)}%</h2><p>{displayTime(attempt.completed)}</p></div>
      {!!cards.length && <button className="button" onClick={retry}>Retry {cards.length} incorrect</button>}</div>
    {!!skipped && <p className="notice">{skipped} missed question(s) unavailable for retry because the current cards were deleted or need reviewed choices.</p>}
    <div className="section-row"><h2>Answer review</h2></div><div className="stack">{attempt.questions.map((q, i) =>
      <article className="panel stack" key={i}><small>Question {i + 1} · {q.selected === q.answer ? 'Correct' : q.selected === null ? 'Unanswered' : 'Incorrect'}</small><h3>{q.prompt}</h3>
        <ul className="review-choices">{q.choices.map(choice => <li key={choice} data-result={choiceResult(choice, q.answer, q.selected)}>{choice}{choice === q.selected && <b> · Your answer</b>}{choice === q.answer && <b> · Correct answer</b>}</li>)}</ul>
      </article>)}</div></>
}

function choiceResult(choice: string, answer: string, selected: string | null) {
  if (choice === answer) return 'correct'
  if (choice === selected) return 'incorrect'
}
