import { uid, validChoices } from './model.ts'
import type { Attempt, Card, Deck, Folder, Library, Question, Quiz, SourceEvidence } from './model'
import { lectures } from './samples.ts'

// Decode into fresh objects so only fields in the backup format are restored.
function fail(): never { throw new Error('This file contains invalid or inconsistent WaniKnow? data.') }
function obj(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return fail()
  return v as Record<string, unknown>
}
function list(v: unknown): unknown[] { return Array.isArray(v) ? v : fail() }
function str(v: unknown, blank = false) {
  return typeof v === 'string' && (blank || v.trim()) ? v : fail()
}
function bool(v: unknown) { return typeof v === 'boolean' ? v : fail() }
function integer(v: unknown, min: number, max: number): number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : fail()
}
function date(v: unknown) {
  const s = str(v)
  return Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : fail()
}
function unique<T>(items: T[]) { return new Set(items).size === items.length ? items : fail() }
function pages(v: unknown) { return unique(list(v).map(n => integer(n, 1, 100000))) }
function evidence(v: unknown): SourceEvidence {
  const e = obj(v)
  if (e.basis !== 'text' && e.basis !== 'visual') return fail()
  const value = { fact: str(e.fact), quote: str(e.quote), location: str(e.location), basis: e.basis }
  if ([value.fact, value.quote, value.location].some(s => s.length > 2000)) return fail()
  return value as SourceEvidence
}
function card(v: unknown): Card {
  const c = obj(v), wrong = list(c.wrong).map(s => str(s, true))
  if (wrong.length !== 3) fail()
  const firstReview = c.firstReview === null ? null : date(c.firstReview)
  const lastReview = c.lastReview === null ? null : date(c.lastReview)
  if (Boolean(firstReview) !== Boolean(lastReview) || (firstReview && lastReview && lastReview < firstReview)) fail()
  return { id: str(c.id), prompt: str(c.prompt), answer: str(c.answer), wrong, pages: pages(c.pages),
    difficult: bool(c.difficult), firstReview, lastReview, needsReview: bool(c.needsReview),
    ...(c.evidence == null ? {} : { evidence: evidence(c.evidence) }) }
}
function deck(v: unknown): Deck {
  const d = obj(v), refs = pages(d.pages), cards = list(d.cards).map(card)
  if (cards.some(c => c.pages.some(n => !refs.includes(n)))) fail()
  let generation: Deck['generation'] = null
  if (d.generation !== null) {
    const g = obj(d.generation), sample = lectures.find(l => l.id === g.sample)
    if (g.kind === 'gemini') {
      const total = integer(g.total, 1, 100000)
      if (!refs.length || typeof g.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(g.fingerprint)) return fail()
      generation = { kind: 'gemini', fingerprint: g.fingerprint, total, completed: integer(g.completed, 0, total) }
      if (g.inputVersion !== undefined) {
        if (g.inputVersion !== 2 || total !== refs.length) return fail()
        generation.inputVersion = 2
      }
    } else {
      if (!sample || !refs.length || refs.some(n => n > sample.pages.length)) return fail()
      generation = { sample: sample.id, completed: integer(g.completed, 0, refs.length) }
    }
  }
  return { id: str(d.id), title: str(d.title), folder: d.folder === null ? null : str(d.folder),
    filename: str(d.filename, true), pages: refs, cards, generation }
}
function question(v: unknown): Question {
  const q = obj(v), choices = list(q.choices).map(s => str(s)), answer = str(q.answer)
  if (choices.length !== 4 || !choices.includes(answer) || !validChoices(answer, choices.filter(s => s !== answer))) fail()
  const selected = q.selected === null ? null : str(q.selected)
  if (selected !== null && !choices.includes(selected)) fail()
  return { cardId: str(q.cardId), prompt: str(q.prompt), answer, choices, selected }
}
export function decodeQuiz(v: unknown): Quiz {
  const q = obj(v), questions = list(q.questions).map(question)
  unique(questions.map(x => x.cardId))
  if (q.mode !== 'feedback' && q.mode !== 'exam') return fail()
  return { id: str(q.id), deckId: str(q.deckId), mode: q.mode, started: date(q.started), questions,
    index: integer(q.index, 0, questions.length - 1), parent: q.parent === null ? null : str(q.parent) }
}
export function decodeLibrary(v: unknown): Library {
  const data = obj(v)
  const folders: Folder[] = list(data.folders).map(v => { const f = obj(v); return { id: str(f.id), name: str(f.name) } })
  const decks = list(data.decks).map(deck)
  const attempts: Attempt[] = list(data.attempts).map(v => {
    const raw = obj(v), quiz = decodeQuiz(v)
    const attempt: Attempt = { ...quiz, completed: date(raw.completed) }
    if (raw.score !== undefined) {
      const earned = quiz.questions.filter(q => q.selected === q.answer).length
      if (raw.score !== earned) return fail()
      attempt.score = earned
    }
    return attempt
  })
  const folderIds = new Set(unique(folders.map(f => f.id))), deckIds = new Set(unique(decks.map(d => d.id)))
  unique(decks.flatMap(d => d.cards.map(c => c.id)))
  unique(attempts.map(a => a.id))
  if (decks.some(d => d.folder !== null && !folderIds.has(d.folder))) fail()
  const parents = new Map(attempts.map(a => [a.id, a.deckId]))
  if (attempts.some(a => !deckIds.has(a.deckId) || (a.parent !== null && parents.get(a.parent) !== a.deckId))) fail()
  return { folders, decks, attempts }
}
export function exportBackup({ folders, decks, attempts }: Library) {
  return JSON.stringify({ format: 'waniknow', version: 1, folders, decks, attempts }, null, 2)
}
export function importBackup(text: string): Library {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error('Choose a valid JSON backup file.') }
  const data = obj(raw)
  // Continue accepting backups exported before the WaniKnow? rename.
  if ((data.format !== 'waniknow' && data.format !== 'recall-club') || data.version !== 1) throw new Error('Choose a WaniKnow? version 1 backup.')
  const { folders, decks, attempts } = decodeLibrary(data)
  function remapper() {
    const ids = new Map<string, string>()
    return (id: string) => {
      if (!ids.has(id)) ids.set(id, uid())
      return ids.get(id)!
    }
  }
  const folderId = remapper(), deckId = remapper(), cardId = remapper(), attemptId = remapper()
  return {
    folders: folders.map(f => ({ ...f, id: folderId(f.id) })),
    decks: decks.map(d => ({ ...d, id: deckId(d.id), folder: d.folder && folderId(d.folder),
      cards: d.cards.map(c => ({ ...c, id: cardId(c.id) })) })),
    attempts: attempts.map(a => ({ ...a, id: attemptId(a.id), deckId: deckId(a.deckId), parent: a.parent && attemptId(a.parent),
      questions: a.questions.map(q => ({ ...q, cardId: cardId(q.cardId) })) }))
  }
}
