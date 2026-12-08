export type SourceEvidence = { fact: string; quote: string; location: string; basis: 'text' | 'visual' }
export type Card = {
  id: string
  prompt: string
  answer: string
  wrong: string[]
  pages: number[]
  difficult: boolean
  firstReview: string | null
  lastReview: string | null
  needsReview: boolean
  evidence?: SourceEvidence
}
export type Folder = { id: string, name: string }
export type Deck = {
  id: string, title: string, folder: string | null, filename: string,
  pages: number[], cards: Card[],
  generation: { sample: string, completed: number } | { kind: 'gemini', fingerprint: string, total: number, completed: number, inputVersion?: 2 } | null
}
export type Question = {
  cardId: string, prompt: string, answer: string, choices: string[], selected: string | null
}
export type Quiz = {
  id: string, deckId: string, mode: 'feedback' | 'exam', started: string,
  questions: Question[], index: number, parent: string | null
}
export type Attempt = Quiz & { completed: string, score?: number }
export type Library = { folders: Folder[], decks: Deck[], attempts: Attempt[] }
export type Workspace = Library & { quizzes: Quiz[] }

export function uid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
}
export function newCard(prompt = '', answer = '', wrong = ['', '', ''], pages: number[] = []): Card {
  return { id: uid(), prompt, answer, wrong, pages, difficult: false, firstReview: null, lastReview: null, needsReview: false }
}
export function makeDeck(title: string, folder: string | null): Deck {
  return { id: uid(), title, folder, filename: '', pages: [], cards: [], generation: null }
}
export function validChoices(answer: string, wrong: string[]) {
  const words = [answer, ...wrong].map(word => word.trim().toLowerCase())
  return words.length === 4 && words.every(Boolean) && new Set(words).size === 4
}
export const eligible = (card: Card) => !card.needsReview && validChoices(card.answer, card.wrong)
export const reviewed = (deck: Deck) => deck.cards.filter(card => card.firstReview).length
export const lastStudy = (deck: Deck) => deck.cards.reduce<string | null>((latest, card) =>
  card.lastReview && (!latest || card.lastReview > latest) ? card.lastReview : latest, null)
export const score = (quiz: Quiz) => quiz.questions.filter(q => q.selected === q.answer).length
export function shuffled<T>(items: T[]) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
export function beginQuiz(deckId: string, cards: Card[], count: number, mode: Quiz['mode'], parent: string | null = null): Quiz {
  if (!Number.isInteger(count) || count < 1 || count > cards.length || !cards.every(eligible)) throw new Error('Choose a valid number of quiz-ready cards.')
  return {
    id: uid(), deckId, mode, parent, started: new Date().toISOString(), index: 0,
    questions: shuffled(cards).slice(0, count).map(c => ({
      cardId: c.id, prompt: c.prompt, answer: c.answer, choices: shuffled([c.answer, ...c.wrong]), selected: null
    }))
  }
}
export function retryCards(deck: Deck, attempt: Attempt) {
  const missed = attempt.questions.filter(q => q.answer !== q.selected)
  const ids = new Set(missed.map(q => q.cardId))
  const cards = deck.cards.filter(c => ids.has(c.id) && eligible(c))
  return { cards, skipped: missed.length - cards.length }
}
export function parsePages(input: string, total: number) {
  const pages = new Set<number>()
  for (const part of input.split(',')) {
    const range = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part)
    if (!range) throw new Error('Enter page numbers or ranges, such as 1, 3-4.')
    const start = Number(range[1]), end = Number(range[2] ?? range[1])
    if (start < 1 || end > total || end < start) throw new Error(`Choose ascending page ranges between 1 and ${total}.`)
    for (let page = start; page <= end; page++) pages.add(page)
  }
  return [...pages].sort((a, b) => a - b)
}
export const displayTime = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
