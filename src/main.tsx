import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/outfit'
import '@fontsource-variable/caveat'
import { BrandMark, CardStack, Spark, Sprout, StarPal } from './Artwork'

import { useLocation } from './navigation'
import type { Theme } from './Settings'
import './styles.css'

const Workspace = lazy(() => import('./Workspace').then(module => ({ default: module.Workspace })))

type IconName = 'cards' | 'book' | 'file' | 'flip' | 'next' | 'previous' | 'sun' | 'moon' | 'pen' | 'layers' | 'menu' | 'close'
function Icon({ name, size = 20 }: { name: IconName, size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    cards: <><path d="m4 7-2 12 13 2"/><rect x="7" y="3" width="14" height="15" rx="2"/><path d="m14 7 .9 2.6 2.6.9-2.6 1L14 14l-1-2.5-2.5-1 2.5-.9Z"/></>,
    book: <><path d="M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1Z"/><path d="M12 6v14"/></>,
    file: <><path d="M5 2h9l5 5v15H5Z"/><path d="M14 2v6h5M8 12h8m-8 4h6"/></>,
    flip: <><path d="M4 11a8 8 0 0 1 14-4l2 2m0-5v5h-5M20 13a8 8 0 0 1-14 4l-2-2m0 5v-5h5"/></>,
    next: <path d="m9 5 7 7-7 7"/>, previous: <path d="m15 5-7 7 7 7"/>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></>,
    moon: <path d="M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z"/>,
    pen: <><path d="m4 16 12-12q2-2 4 0t0 4L8 20l-5 1Z"/><path d="m14 6 4 4"/></>,
    layers: <><path d="m2 8 10-5 10 5-10 5Z"/><path d="m2 12 10 5 10-5m-20 9"/></>,
    menu: <path d="M3 7h18M3 12h18M3 17h18"/>, close: <path d="m5 5 14 14M19 5 5 19"/>
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

const navLinks = [['How it works', '#how-it-works'], ['Study demo', '#study-demo'], ['FAQ', '#faq']]
const sample = [
  { question: 'What process turns light energy into chemical energy?', answer: 'Photosynthesis', term: 'Photosynthesis', excerpt: ' converts light energy into chemical energy that plants store in sugars.' },
  { question: 'Which pigment absorbs light for photosynthesis?', answer: 'Chlorophyll', term: 'Chlorophyll', excerpt: ' is the green pigment that absorbs light for photosynthesis.' },
  { question: 'Where does photosynthesis take place in plant cells?', answer: 'Chloroplasts', term: 'Chloroplasts', excerpt: ' are the structures in plant cells where photosynthesis takes place.' },
]

function Demo() {
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  function move(by: number) {
    setIndex(i => (i + by + sample.length) % sample.length)
    setFlipped(false)
  }
  return <section className="desk" id="study-demo" aria-labelledby="demo-heading" tabIndex={-1}>
    <header className="desk-bar">
      <div className="window-dots" aria-hidden="true"><i/><i/><i/></div>
      <div className="desk-name"><Icon name="book" size={18}/><h2 id="demo-heading">Study desk</h2></div>
      <span className="demo-label">Interactive demo</span>
    </header>
    <div className="desk-body">
      <div className="source-column">
        <p className="label"><Icon name="file" size={16}/> Lecture excerpt</p>
        <article className="paper">
          <div className="paper-tape" aria-hidden="true"/>
          <span className="file-meta">BIOLOGY 101 <span> / </span> PAGE 04</span>
          <h3>Photosynthesis</h3>
          <Sprout/>
          <p><mark>{sample[index].term}</mark>{sample[index].excerpt}</p>
          <div className="paper-footer"><span/>Plant Biology.pdf</div>
        </article>
      </div>
      <span className="conversion" aria-hidden="true">→</span>
      <div className="card-column">
        <p className="label"><Icon name="cards" size={17}/> Flashcard preview</p>
        <button className={'flashcard' + (flipped ? ' answer' : '')} onClick={() => setFlipped(f => !f)} aria-label={flipped ? 'Show question' : 'Reveal flashcard answer'}>
          <span className="card-inner" aria-live="polite">
            <span className="card-top"><span className="card-type">{flipped ? 'ANSWER' : 'QUESTION'}</span><span className="card-count">{index + 1} / {sample.length}</span></span>
            <strong className="card-text">{flipped ? sample[index].answer : sample[index].question}</strong>
            <span className="flip-hint"><Icon name="flip" size={15}/>{flipped ? 'Flip to question' : 'Click to flip'}</span>
          </span>
        </button>
        <div className="deck-controls">
          <button aria-label="Previous flashcard" onClick={() => move(-1)}><Icon name="previous" size={16}/></button>
          <span className="deck-dots" aria-hidden="true">{sample.map((card, i) => <i key={card.term} className={i === index ? 'active' : ''}/>)}</span>
          <button aria-label="Next flashcard" onClick={() => move(1)}><Icon name="next" size={16}/></button>
        </div>
      </div>
    </div>
  </section>
}

const steps = [
  { icon: 'file', title: 'Pick your pages', copy: 'Choose the pages you need from a lecture PDF and check the extracted text.' },
  { icon: 'pen', title: 'Make the deck yours', copy: 'Review the flashcards, edit their wording, and keep the source pages close by.' },
  { icon: 'cards', title: 'Put recall to work', copy: 'Flip through your deck, revisit difficult cards, or practice with a multiple-choice quiz.' },
] as const
const faqs = [
  ['Can I try it with my own PDF?', 'Open the library and choose Import lecture. Select a text-based PDF, inspect the pages you want to study, and send them to Gemini to generate editable flashcards.'],
  ['Is this a shared study library?', 'Recall Club is designed for one private account with a personal library of courses and lecture decks.'],
  ['Can I use the demo on my phone or iPad?', 'Yes. Tap a card to reveal its answer, then use the previous and next controls to explore the sample deck.'],
]

function App() {
  const path = useLocation()
  const [menu, setMenu] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const [theme, setTheme] = useState<'dark' | 'light' | null>(() => {
    try { const stored = localStorage.getItem('recall-theme'); return stored === 'dark' || stored === 'light' ? stored : null }
    catch { return null }
  })
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const dark = theme ? theme === 'dark' : systemDark
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)')
    const changed = () => setSystemDark(query.matches)
    query.addEventListener('change', changed)
    return () => query.removeEventListener('change', changed)
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  function changeTheme(next: Theme) {
    setTheme(next === 'system' ? null : next)
    try { localStorage.setItem('recall-theme', next) } catch { /* Theme still applies for this visit. */ }
  }
  function toggleTheme() { changeTheme(dark ? 'light' : 'dark') }
  useEffect(() => {
    setMenu(false)
    if (path.split('?')[0] === '/') document.title = 'Recall Club · Your personal study space'
  }, [path])
  if (path.split('?')[0] !== '/') return <Suspense fallback={<p role="status">Opening study desk...</p>}><Workspace path={path} theme={theme ?? 'system'} changeTheme={changeTheme}/></Suspense>
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <div className="purple-world" id="top">
      <header className="top-bar"><div className="header-content">
        <a className="brand" href="#top" aria-label="Recall Club home"><BrandMark/>Recall Club<span>.</span></a>
        <nav aria-label="Main navigation" className="desktop-nav">{navLinks.map(([label, href]) => <a key={href} href={href}>{label}</a>)}</nav>
        <div className="header-actions"><button className="icon-button" onClick={toggleTheme} aria-label={'Switch to ' + (dark ? 'light' : 'dark') + ' theme'}><Icon name={dark ? 'sun' : 'moon'} size={19}/></button>
          <a className="button nav-cta" href="/library">Open library</a>
          <button ref={menuButton} className="icon-button menu-toggle" aria-expanded={menu} aria-controls="mobile-nav" aria-label={menu ? 'Close navigation' : 'Open navigation'} onClick={() => setMenu(!menu)}><Icon name={menu ? 'close' : 'menu'}/></button>
        </div>
        {menu && <nav id="mobile-nav" className="mobile-nav" aria-label="Mobile navigation" onKeyDown={e => { if (e.key === 'Escape') { setMenu(false); menuButton.current?.focus() } }}>{navLinks.map(([label, href]) => <a key={href} href={href} onClick={() => setMenu(false)}>{label}</a>)}</nav>}
      </div></header>
      <main id="main">
        <section className="hero" aria-labelledby="headline">
          <div className="hero-art left-art"><StarPal/></div>
          <Spark className="sky-star s-one"/><Spark className="sky-star s-two"/><Spark className="sky-star s-three"/>
          <div className="hero-art right-art"><CardStack/></div>
          <div className="hero-copy">
            <p className="kicker"><Spark/> Your personal study space</p>
            <h1 id="headline">Less cramming.<br/><em>More recalling.<svg viewBox="0 0 430 18" preserveAspectRatio="none" aria-hidden="true"><path d="M4 12Q181 0 422 9M88 16Q253 9 387 13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"/></svg></em></h1>
            <p className="intro">Turn your lecture PDFs into bite-sized flashcards and quizzes.<br className="wide-only"/> A little practice makes a lot stick.</p>
            <a className="button hero-cta" href="#study-demo"><Icon name="cards"/>Try the study demo</a>
          </div>
          <div className="hand-note" aria-hidden="true">give it a flip!<svg viewBox="0 0 96 83"><path d="M7 4c-5 21 7 42 27 39 19-5 7-23-5-14-17 16 8 37 45 38m-10-9 13 9-13 8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
        </section>
        <Demo/>
      </main>
    </div>
    <section id="how-it-works" className="steps-section content-wrap">
      <h2>From lecture to <em>long-term memory.</em></h2>
      <p className="section-intro">How your personal study space works.</p>
      <div className="step-grid">{steps.map(step => <article className="step" key={step.title}><Icon name={step.icon} size={32}/><h3>{step.title}</h3><p>{step.copy}</p></article>)}</div>
    </section>
    <section id="faq" className="faq content-wrap"><h2>A few <em>questions.</em></h2><div>{faqs.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></section>
    <footer><a className="brand" href="#top"><BrandMark/>Recall Club<span>.</span></a><a className="back-top" href="#top">Back to top</a></footer>
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)
