import { newCard } from './model.ts'

type Term = [answer: string, question: string]
type Lecture = { id: string, pages: Term[][] }

// Retained for decoding old backups and resuming existing sample decks.
export const lectures: Lecture[] = [
  { id: 'plants', pages: [
    [
      ['Cell wall', 'Which rigid outer layer supports a plant cell?'],
      ['Central vacuole', 'Which organelle stores water and helps maintain pressure?']
    ],
    [
      ['Xylem', 'Which tissue carries water and minerals from the roots?'],
      ['Phloem', 'Which tissue transports sugars from sources to sinks?']
    ],
    [],
    [
      ['Photosynthesis', 'What process turns light energy into chemical energy?'],
      ['Chlorophyll', 'Which pigment absorbs light for photosynthesis?'],
      ['Chloroplasts', 'Where does photosynthesis take place in plant cells?']
    ]
  ] },
  { id: 'memory', pages: [
    [
      ['Encoding', 'Which process transforms incoming information for storage?'],
      ['Retrieval', 'Which process brings stored information back into awareness?']
    ],
    [
      ['Episodic memory', 'What type of memory holds personal experiences tied to a time and place?'],
      ['Semantic memory', 'What type of memory stores facts and concepts?'],
      ['Procedural memory', 'What type of memory supports learned skills such as riding a bicycle?']
    ]
  ] }
]
export function sampleCards(lecture: Lecture, page: number) {
  const terms = lecture.pages.flatMap(p => p.map(t => t[0]))
  return lecture.pages[page - 1].map(([answer, prompt]) =>
    newCard(prompt, answer, terms.filter(t => t !== answer).slice(0, 3), [page]))
}
