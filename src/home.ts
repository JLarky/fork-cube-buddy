import './home.css'
import { type Engine, solved } from './engine'
import { cases, frames, yellowUp } from './pll'
import { patterns, preview } from './patterns'
import { longDemo } from './practice'
import { back, btn, next, t } from './ui'

function destination(number: number, action: string, title: string, subtitle: string, state: string) {
  return `<button class="btn destination" data-action="${action}">
    <em aria-hidden="true">0${number}</em>
    <span class="illustration">${preview(state)}</span>
    <strong>${title}</strong><small>${subtitle}</small>
  </button>`
}

export function home(engine: Engine, resume: boolean) {
  const checker = patterns.find((p) => p.id === 'checkerboard')!
  return `<section class="welcome">
    <h1>${t('What shall we do ', 'Was machen wir ')}<em>${t('today?', 'heute?')}</em></h1>
    <p class="fine">${t('Over 43 quintillion combinations · one buddy', 'Über 43 Trillionen Kombinationen · ein Buddy')}</p>
    ${resume ? next('resume', t('Keep solving', 'Weitermachen')) : ''}
    <div class="destinations">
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
    </div>
    <footer class="source">
      <a href="https://github.com/mitsuhiko/cube-buddy" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6 0-3.2 0 0 1-.3 3.4 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.8.1 3.2.8.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1.1.9 2.2v3.3c0 .3.1.7.8.6A12 12 0 0 0 12 .3"/></svg> ${t('Open source on GitHub', 'Open Source auf GitHub')}</a>
      <span class="sep" aria-hidden="true">·</span>
      <span>${t('Made by Armin Ronacher', 'Von Armin Ronacher')}<span aria-hidden="true">·</span><a href="https://github.com/mitsuhiko/cube-buddy/blob/main/LICENSE" target="_blank" rel="noopener">MIT</a></span>
    </footer>
  </section>`
}

export const startPage = (learn: boolean) => `<section class="hero">
  ${back('home')}
  <div class="title">
    <h1>${learn ? t('Learn to<br>', 'Lösen<br>') : t('Solve my<br>', 'Würfel<br>')}<em>${learn ? t('solve!', 'lernen!') : t('cube!', 'lösen!')}</em></h1>
    <p>${learn ? t('I’ll show you what to turn and why,<br>one little step at a time.', 'Ich zeige dir, was du drehen musst und warum. Schritt für Schritt.') : t('Scan your cube or enter the colors. I’ll find a short solution.', 'Scanne deinen Würfel oder gib die Farben ein. Ich finde einen kurzen Lösungsweg.')}</p>
  </div>
  <div class="art">
    <svg class="doodles" viewBox="0 0 540 500" aria-hidden="true">
      <g transform="translate(0 232) rotate(-16 270 72)"><rect x="190" y="0" width="2000" height="24" fill="#f13946"/><rect x="202" y="24" width="2000" height="24" fill="#ff8327"/><rect x="214" y="48" width="2000" height="24" fill="#ffda32"/><rect x="226" y="72" width="2000" height="24" fill="#09c78a"/><rect x="238" y="96" width="2000" height="24" fill="#2784ff"/><rect x="250" y="120" width="2000" height="24" fill="#fffdf6"/></g>
    </svg>
    <div id="model"></div>
    <div class="spin">${t('Drag to spin!', 'Dreh mich!')}<svg viewBox="0 0 89 60" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"><path d="M3 51C63 59 90 2 44 14C27 20 57 59 81 6M66 12 82 4 84 20"/></svg></div>
  </div>
  <div class="actions">
    <div class="row start">${btn('scan', t('Scan my cube', 'Würfel scannen'), 'Camera', 'primary')}
      ${btn('manual', t('Enter colors', 'Farben wählen'), 'Palette')}</div>
    ${
      learn
        ? `<div class="row study-links">
      ${btn('demo', t('Demo', 'Demo'), 'CirclePlay', 'link')}
      ${btn('library', t('Tricks', 'Tricks'), 'BookOpen', 'link')}
      ${btn('practice', t('Practice', 'Üben'), 'Shuffle', 'link')}
    </div>`
        : ''
    }
  </div>
</section>`
