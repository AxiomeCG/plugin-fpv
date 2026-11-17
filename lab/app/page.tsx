import { COMMUNITY_MAPS } from '@/components/pascal/community-list'
import './home.css'

export const metadata = { title: 'Pascal FPV · Demo maps' }

const DEMOS = [
  {
    step: '01',
    title: 'Starter House',
    airframe: 'Tiny Whoop 65 mm',
    href: '/pascal?map=whoop-house',
    text: 'The Starter House template from editor.pascal.app: five furnished rooms on one floor, in the real editor. Take off in the living room, weave through the doorways into the kitchen and bedroom — and out through a window if you are fast enough.',
    tags: ['Pascal template', 'Indoor', 'Breakable glass'],
  },
  {
    step: '02',
    title: 'House in its street',
    airframe: 'Cinewhoop 3"',
    href: '/pascal?map=cinewhoop-neighbourhood',
    text: 'The three-level showcase house from the Pascal landing page, set in a neighbourhood of streets and houses. The real-estate one-take: in through the front door, across the living room, out over the garden.',
    tags: ['Pascal editor', 'Indoor + outdoor', 'Surroundings'],
  },
  {
    step: '03',
    title: 'Race circuit',
    airframe: '5" freestyle',
    href: '/sandbox?map=race',
    text: 'Twelve gates and ~340 m a lap around a concrete bando: high by the tower, low past the containers, and an indoor section under the slab. Lap timer and next-gate marker.',
    tags: ['Lab renderer', 'FPV lens', 'Lap timing'],
  },
]

export default function Home() {
  return (
    <main className="home">
      <header>
        <p className="eyebrow">Pascal FPV</p>
        <h1>Three demo flights</h1>
        <p className="lede">
          One airframe per map. Keyboard or radio — <kbd>R</kbd> reset, <kbd>T</kbd> flip over, <kbd>Esc</kbd> land in the
          editor.
        </p>
      </header>
      <ol className="demos">
        {DEMOS.map((d) => (
          <li key={d.step}>
            <a className="demo" href={d.href}>
              <span className="step">{d.step}</span>
              <span className="airframe">{d.airframe}</span>
              <h2>{d.title}</h2>
              <p>{d.text}</p>
              <span className="tags">
                {d.tags.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </span>
              <span className="go">Fly →</span>
            </a>
          </li>
        ))}
      </ol>
      <section className="community">
        <h2>Community maps</h2>
        <p className="lede">
          Featured projects from editor.pascal.app whose authors allow duplication. <kbd>E</kbd> opens the door ahead.
        </p>
        <ul>
          {COMMUNITY_MAPS.map((m) => (
            <li key={m.id}>
              <a href={`/pascal?map=${m.id}`}>
                <strong>{m.label}</strong>
                <span className="by">by {m.author}</span>
                <span className="text">{m.description}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <footer>
        <a href="/sandbox">Lab: settings, calibration, training hall</a>
        <a href="/pascal">Pascal editor: all maps</a>
      </footer>
    </main>
  )
}
