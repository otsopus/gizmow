import { makeDeck, uid, type Workspace } from '../../src/model.ts'
import { lectures, sampleCards } from '../../src/samples.ts'

export function seed(): Workspace {
  const samples = [
    { ...lectures[0], title: 'Plant Biology', course: 'Biology 101' },
    { ...lectures[1], title: 'Learning and Memory', course: 'Psychology' },
  ]
  const folders = samples.map(l => ({ id: uid(), name: l.course }))
  const decks = samples.map((l, i) => {
    const deck = makeDeck(l.title, folders[i].id)
    const pages = l.pages.map((_, n) => n + 1).filter(n => l.pages[n - 1].length)
    return { ...deck, filename: l.title + '.pdf', pages, cards: pages.flatMap(n => sampleCards(l, n)),
      generation: { sample: l.id, completed: pages.length } }
  })
  return { folders, decks, attempts: [], quizzes: [] }
}
