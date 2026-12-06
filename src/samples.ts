import { newCard, uid } from './model.ts'
import type { Deck, Workspace } from './model'

type Term = [answer: string, description: string, question: string]
type Page = { title: string, terms: Term[] }
export type Lecture = { id: string, title: string, course: string, pages: Page[] }

export const lectures: Lecture[] = [
  { id: 'plants', title: 'Plant Biology', course: 'Biology 101', pages: [
    { title: 'Plant cells', terms: [
      ['Cell wall', 'The cell wall is the rigid outer layer that supports a plant cell.', 'Which rigid outer layer supports a plant cell?'],
      ['Central vacuole', 'The central vacuole stores water and helps maintain pressure in a plant cell.', 'Which organelle stores water and helps maintain pressure?']
    ] },
    { title: 'Transport', terms: [
      ['Xylem', 'Xylem carries water and dissolved minerals from roots toward leaves.', 'Which tissue carries water and minerals from the roots?'],
      ['Phloem', 'Phloem transports sugars from sources to sinks in a plant.', 'Which tissue transports sugars from sources to sinks?']
    ] },
    { title: 'Leaf diagram', terms: [] },
    { title: 'Photosynthesis', terms: [
      ['Photosynthesis', 'Photosynthesis converts light energy into chemical energy that plants store in sugars.', 'What process turns light energy into chemical energy?'],
      ['Chlorophyll', 'Chlorophyll is the green pigment that absorbs light for photosynthesis.', 'Which pigment absorbs light for photosynthesis?'],
      ['Chloroplasts', 'Chloroplasts are the structures in plant cells where photosynthesis takes place.', 'Where does photosynthesis take place in plant cells?']
    ] }
  ] },
  { id: 'memory', title: 'Learning and Memory', course: 'Psychology', pages: [
    { title: 'Forming memories', terms: [
      ['Encoding', 'Encoding transforms incoming information into a form that can be stored.', 'Which process transforms incoming information for storage?'],
      ['Retrieval', 'Retrieval brings previously stored information back into awareness.', 'Which process brings stored information back into awareness?']
    ] },
    { title: 'Types of memory', terms: [
      ['Episodic memory', 'Episodic memory stores personal experiences associated with a time and place.', 'What type of memory holds personal experiences tied to a time and place?'],
      ['Semantic memory', 'Semantic memory stores general knowledge about concepts and facts.', 'What type of memory stores facts and concepts?'],
      ['Procedural memory', 'Procedural memory supports learned skills such as riding a bicycle.', 'What type of memory supports learned skills such as riding a bicycle?']
    ] }
  ] }
]
export function sampleCards(lecture: Lecture, page: number) {
  const terms = lecture.pages.flatMap(p => p.terms.map(t => t[0]))
  return lecture.pages[page - 1].terms.map(([answer, , prompt]) =>
    newCard(prompt, answer, terms.filter(t => t !== answer).slice(0, 3), [page]))
}
export function makeDeck(title: string, folder: string | null): Deck {
  return { id: uid(), title, folder, filename: '', pages: [], cards: [], generation: null }
}
export function seed(): Workspace {
  const folders = lectures.map(l => ({ id: uid(), name: l.course }))
  const decks = lectures.map((l, i) => {
    const deck = makeDeck(l.title, folders[i].id)
    const pages = l.pages.map((_, n) => n + 1).filter(n => l.pages[n - 1].terms.length)
    return { ...deck, filename: l.title + '.pdf', pages, cards: pages.flatMap(n => sampleCards(l, n)),
      generation: { sample: l.id, completed: pages.length } }
  })
  return { folders, decks, attempts: [], quizzes: [], signedIn: true }
}
