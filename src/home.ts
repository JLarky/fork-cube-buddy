import './home.css'
import { traceBig } from './big-moves'
import { type Engine, faces, solved, solved2 } from './engine'
import { cases, frames, yellowUp } from './pll'
import { patterns, patterns2, preview } from './patterns'
import { bigSize, size, sizes, small, type Big } from './size'
import { longDemo } from './practice'
import { back, btn, next, t } from './ui'

const footer = `<footer class="source">
      <a href="https://github.com/mitsuhiko/cube-buddy" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6 0-3.2 0 0 1-.3 3.4 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.8.1 3.2.8.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1.1.9 2.2v3.3c0 .3.1.7.8.6A12 12 0 0 0 12 .3"/></svg> ${t('Open source on GitHub', 'Open Source auf GitHub')}</a>
      <span class="sep" aria-hidden="true">·</span>
      <span>${t('Made by Armin Ronacher', 'Von Armin Ronacher')}<span aria-hidden="true">·</span><a href="https://github.com/mitsuhiko/cube-buddy/blob/main/LICENSE" target="_blank" rel="noopener">MIT</a></span>
    </footer>`

// What a saved walk was doing, if there is one.
export type Resume = 'solve' | 'shuffle' | undefined
const resumeButton = (resume: Resume) =>
  resume ? next('resume', resume === 'shuffle' ? t('Keep shuffling', 'Weiter mischen') : t('Keep solving', 'Weitermachen')) : ''

function destination(number: number, action: string, title: string, subtitle: string, state: string) {
  return `<button class="btn destination" data-action="${action}">
    <em aria-hidden="true">0${number}</em>
    <span class="illustration">${preview(state)}</span>
    <strong>${title}</strong><small>${subtitle}</small>
  </button>`
}

function sizeSwitch() {
  const choices = sizes.map(
    (n) => `<button data-action="size-${n}" aria-pressed="${n === size()}">${n}×${n}</button>`,
  )
  return `<div class="pattern-modes size-modes" role="group" aria-label="${t('Which cube?', 'Welcher Würfel?')}">${choices.join('')}</div>`
}

// Big cubes, so far: solving a 5x5, and a look at a 7x7.
export const bigMix = (n: Big) =>
  traceBig([...faces].map((f) => f.repeat(n * n)).join(''), bigScramble).at(-1)!
const bigScramble = "R Uw2 F' Rw U Fw' D2 Lw B' Uw R2 Fw L' Dw F Rw2 U' Bw R".split(' ')
function bigHome(n: Big, resume: Resume) {
  return `<section class="welcome">
    <h1>${t('What shall we do ', 'Was machen wir ')}<em>${t('today?', 'heute?')}</em></h1>
    <p class="fine">${n === 5 ? t('Over 10<sup>74</sup> combinations · one buddy', 'Über 10<sup>74</sup> Kombinationen · ein Buddy') : t('Over 10<sup>160</sup> combinations · one buddy', 'Über 10<sup>160</sup> Kombinationen · ein Buddy')}</p>
    ${sizeSwitch()}
    <div class="destinations one">
      ${
        n === 5
          ? destination(
              1,
              'solver',
              t('Solve my cube', 'Würfel lösen'),
              t('Find a short solution', 'Schnell zum Ziel'),
              bigMix(n),
            )
          : destination(
              1,
              'solver',
              t('Scan my cube', 'Würfel scannen'),
              t('See it in 3D', 'In 3D ansehen'),
              bigMix(n),
            )
      }
    </div>
    ${resumeButton(resume)}
    ${footer}
  </section>`
}

// The 2x2 has no centers to teach with: just solving and patterns.
function small2(engine: Engine, resume: Resume) {
  const checker = patterns2.find((p) => p.id === 'checkerboard')!
  return `<section class="welcome">
    <h1>${t('What shall we do ', 'Was machen wir ')}<em>${t('today?', 'heute?')}</em></h1>
    <p class="fine">${t('About 3.7 million combinations · one buddy', 'Rund 3,7 Millionen Kombinationen · ein Buddy')}</p>
    ${sizeSwitch()}
    <div class="destinations two">
      ${destination(
        1,
        'solver',
        t('Solve my cube', 'Würfel lösen'),
        t('Find the shortest solution', 'Der kürzeste Weg'),
        engine.apply(solved2, "R U2 F' R U' F2"),
      )}
      ${destination(
        2,
        'patterns',
        t('Patterns', 'Muster'),
        t('Make a design', 'Kleine Kunstwerke'),
        engine.apply(solved2, checker.moves),
      )}
    </div>
    ${resumeButton(resume)}
    ${footer}
  </section>`
}

// Only the centers have their colors yet.
const blank = [...solved].map((c, i) => (i % 9 === 4 ? c : '?')).join('')

export function home(engine: Engine, resume: Resume) {
  if (small()) return small2(engine, resume)
  const n = bigSize()
  if (n) return bigHome(n, resume)
  const checker = patterns.find((p) => p.id === 'checkerboard')!
  return `<section class="welcome">
    <h1>${t('What shall we do ', 'Was machen wir ')}<em>${t('today?', 'heute?')}</em></h1>
    <p class="fine">${t('Over 43 quintillion combinations · one buddy', 'Über 43 Trillionen Kombinationen · ein Buddy')}</p>
    ${sizeSwitch()}
    <div class="destinations five">
      ${destination(
        1,
        'solver',
        t('Solve my cube', 'Würfel lösen'),
        t('Find a short solution', 'Schnell zum Ziel'),
        engine.apply(solved, longDemo),
      )}
      ${destination(
        2,
        'lessons',
        t('Learn to solve', 'Lösen lernen'),
        t('Tricks & practice', 'Tricks & Übungen'),
        engine.apply(solved, "R U R' U'"),
      )}
      ${destination(
        3,
        'patterns',
        t('Patterns', 'Muster'),
        t('Make a design', 'Kleine Kunstwerke'),
        engine.apply(solved, checker.moves),
      )}
      ${destination(
        4,
        'speed',
        'Speedcubing',
        t('Fast in four steps', 'Schnell in vier Schritten'),
        yellowUp(frames(cases.find((p) => p.id === 'Ub')!)[0]),
      )}
      ${destination(
        5,
        'learn',
        'Learn v2',
        t('New lessons, in progress', 'Neue Lektionen, im Aufbau'),
        blank,
      )}
    </div>
    ${resumeButton(resume)}
    ${footer}
  </section>`
}

// What can be done with the scanned cube.
const promise = () =>
  size() === 7
    ? t(
        'Scan your cube or enter the colors. I’ll show it in 3D. Solving a 7×7 is still to come.',
        'Scanne deinen Würfel oder gib die Farben ein. Ich zeige ihn in 3D. Lösen kann ich den 7×7 noch nicht.',
      )
    : t(
        'Scan your cube or enter the colors. I’ll find a short solution.',
        'Scanne deinen Würfel oder gib die Farben ein. Ich finde einen kurzen Lösungsweg.',
      )

export const startPage = (learn: boolean) =>
  hero(
    `${learn ? t('Learn to<br>', 'Lösen<br>') : size() === 7 ? t('Scan my<br>', 'Würfel<br>') : t('Solve my<br>', 'Würfel<br>')}<em>${learn ? t('solve!', 'lernen!') : size() === 7 ? t('cube!', 'scannen!') : t('cube!', 'lösen!')}</em>`,
    learn ? t('I’ll show you what to turn and why,<br>one little step at a time.', 'Ich zeige dir, was du drehen musst und warum. Schritt für Schritt.') : promise(),
    learn
      ? `<div class="row study-links">
      ${btn('demo', t('Demo', 'Demo'), 'CirclePlay', 'link')}
      ${btn('library', t('Tricks', 'Tricks'), 'BookOpen', 'link')}
      ${btn('practice', t('Practice', 'Üben'), 'Shuffle', 'link')}
    </div>`
      : '',
  )

// The page that asks for a cube. `first` replaces scanning as the main button.
export const hero = (title: string, line: string, more = '', first = '') => `<section class="hero">
  ${back('home')}
  <div class="title">
    <h1>${title}</h1>
    <p>${line}</p>
  </div>
  <div class="art">
    <svg class="doodles" viewBox="0 0 540 500" aria-hidden="true">
      <g transform="translate(0 232) rotate(-16 270 72)"><rect x="190" y="0" width="2000" height="24" fill="#f13946"/><rect x="202" y="24" width="2000" height="24" fill="#ff8327"/><rect x="214" y="48" width="2000" height="24" fill="#ffda32"/><rect x="226" y="72" width="2000" height="24" fill="#09c78a"/><rect x="238" y="96" width="2000" height="24" fill="#2784ff"/><rect x="250" y="120" width="2000" height="24" fill="#fffdf6"/></g>
    </svg>
    <div id="model"></div>
    <div class="spin">${t('Drag to spin!', 'Dreh mich!')}<svg viewBox="0 0 89 60" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"><path d="M3 51C63 59 90 2 44 14C27 20 57 59 81 6M66 12 82 4 84 20"/></svg></div>
  </div>
  <div class="actions">
    ${first}
    <div class="row start">${btn('scan', t('Scan my cube', 'Würfel scannen'), 'Camera', first ? 'secondary' : 'primary')}
      ${btn('manual', t('Enter colors', 'Farben wählen'), 'Palette', 'secondary')}</div>
    ${more}
  </div>
</section>`
