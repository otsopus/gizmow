import type { Attempt, Card, Deck, Folder, Workspace } from './model'
import { decodeLibrary } from './backup.ts'

type Row<T> = T & { position: number }
type DeckRow = Row<Omit<Deck, 'cards'>>
type CardRow = Row<Pick<Card, 'id' | 'prompt' | 'answer' | 'wrong' | 'pages'> & { deck_id: string, needs_review: boolean, source_evidence?: Card['evidence'] | null, first_review?: string | null, last_review?: string | null, difficult?: boolean | null }>
export type Snapshot = { revision: number, folders: Row<Folder>[], decks: DeckRow[], cards: CardRow[], attempts?: Attempt[] }
export const emptyWorkspace = (): Workspace => ({ folders: [], decks: [], attempts: [], quizzes: [] })

function rows(workspace: Workspace) {
  return {
    folders: workspace.folders.map(({id, name}, position) => ({id, name, position})),
    decks: workspace.decks.map(({id,title,folder,filename,pages,generation},position) => ({id,title,folder,filename,pages,generation,position})),
    cards: workspace.decks.flatMap(d => d.cards.map((c,position) => ({
      id:c.id, deck_id:d.id, prompt:c.prompt, answer:c.answer, wrong:c.wrong, pages:c.pages, needs_review:c.needsReview, position,
      source_evidence: c.evidence ?? null,
    }))),
  }
}
function diff<T extends { id: string }>(before: T[], after: T[]) {
  const old = new Map(before.map(row => [row.id, JSON.stringify(row)]))
  const put = after.filter(row => {
    const changed = old.get(row.id) !== JSON.stringify(row)
    old.delete(row.id)
    return changed
  })
  return { put, remove: [...old.keys()] }
}
export function libraryChanges(before: Workspace, after: Workspace) {
  const a = rows(before), b = rows(after)
  return { folders: diff(a.folders,b.folders), decks: diff(a.decks,b.decks), cards: diff(a.cards,b.cards) }
}
export function mergeSnapshot(snapshot: Snapshot, device: Workspace): Workspace {
  const prior = new Map(device.decks.flatMap(d => d.cards.map(c => [c.id,c] as const)))
  const groups = new Map<string, Card[]>()
  for (const row of snapshot.cards) {
    const saved = prior.get(row.id)
    const group = groups.get(row.deck_id) ?? []
    group.push({ ...row, ...(row.source_evidence ? { evidence: row.source_evidence } : {}), needsReview: row.needs_review, difficult: 'difficult' in row ? row.difficult === true : saved?.difficult ?? false,
      firstReview: 'first_review' in row ? row.first_review ?? null : saved?.firstReview ?? null,
      lastReview: 'last_review' in row ? row.last_review ?? null : saved?.lastReview ?? null })
    groups.set(row.deck_id,group)
  }
  const ids = new Set(snapshot.decks.map(d => d.id))
  const library = decodeLibrary({ folders: snapshot.folders, decks: snapshot.decks.map(d => ({ ...d,cards: groups.get(d.id) ?? [] })),
    attempts: (snapshot.attempts ?? device.attempts).filter(a => ids.has(a.deckId)) })
  const finished = new Set(library.attempts.map(a => a.id))
  return { ...library, quizzes: device.quizzes.filter(q => ids.has(q.deckId) && !finished.has(q.id)) }
}
export function workspaceSnapshot(data: Workspace, revision: number): Snapshot {
  return { revision, ...rows(data) }
}
