import './home.css'
import { type Engine, solved } from './engine'
import { cases, frames, yellowUp } from './pll'
import { patterns, preview } from './patterns'
import { longDemo } from './practice'
import { back, btn, next, t } from './ui'

function destination(action: string, title: string, subtitle: string, state: string, decoration: string) {
  return `<button class="btn destination" data-action="${action}">
    <span class="illustration">${preview(state)}<svg viewBox="0 0 180 140" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="5">${decoration}</svg></span>
    <strong>${title}</strong><small>${subtitle}</small>
  </button>`
}

export function home(engine: Engine, resume: boolean) {
  const checker = patterns.find((p) => p.id === 'checkerboard')!
  return `<section class="welcome">
    <h1>${t('What shall we do ', 'Was machen wir ')}<em>${t('today?', 'heute?')}
      <svg viewBox="0 0 212 21" preserveAspectRatio="none" aria-hidden="true"><path fill="#ffcd38" d="M3 13Q85 -6 201 5Q215 7 208 13Q206 15 196 14C130 10 76 10 6 21Q-4 18 3 13"/></svg></em></h1>
    ${resume ? next('resume', t('Keep solving', 'Weitermachen')) : ''}
    <div class="destinations">
      ${destination(
        'solver',
        t('Solve my cube', 'Würfel lösen'),
        t('Find a short solution', 'Schnell zum Ziel'),
        engine.apply(solved, longDemo),
        '<path d="M16 43l9 3M23 23l10 9M46 15l2 8M150 103l8 6M154 90l15 2"/>',
      )}
      ${destination(
        'lessons',
        t('Learn to solve', 'Lösen lernen'),
        t('Tricks & practice', 'Tricks & Übungen'),
        engine.apply(solved, "R U R' U'"),
        '<path d="M18 45Q6 79 75 82M62 72l14 10-13 10" stroke="white" stroke-width="10"/><path d="M18 45Q6 79 75 82M62 72l14 10-13 10"/>',
      )}
      ${destination(
        'patterns',
        t('Patterns', 'Muster'),
        t('Make a design', 'Kleine Kunstwerke'),
        engine.apply(solved, checker.moves),
        '<path fill="currentColor" stroke-width="3" d="M147 8Q149 24 164 25Q149 27 147 42Q145 27 130 25Q145 24 147 8ZM23 86Q24 96 33 97Q24 98 23 108Q22 98 13 97Q22 96 23 86Z"/>',
      )}
      ${destination(
        'speed',
        'Speedcubing',
        t('Fast in four steps', 'Schnell in vier Schritten'),
        yellowUp(frames(cases.find((p) => p.id === 'Ub')!)[0]),
        '<path d="M4 57h22M12 72h14M2 87h24M154 31h12M158 44h20"/>',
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
    <h1>${learn ? t('Learn to<br>', 'Lösen<br>') : t('Solve my<br>', 'Würfel<br>')}<em>${learn ? t('solve!', 'lernen!') : t('cube!', 'lösen!')}
      <svg viewBox="0 0 212 21" preserveAspectRatio="none" aria-hidden="true"><path fill="#ffcd38" d="M3 13Q85 -6 201 5Q215 7 208 13Q206 15 196 14C130 10 76 10 6 21Q-4 18 3 13"/></svg></em></h1>
    <p>${learn ? t('I’ll show you what to turn and why,<br>one little step at a time.', 'Ich zeige dir, was du drehen musst und warum. Schritt für Schritt.') : t('Scan your cube or enter the colors. I’ll find a short solution.', 'Scanne deinen Würfel oder gib die Farben ein. Ich finde einen kurzen Lösungsweg.')}</p>
  </div>
  <div class="art">
    <svg class="doodles" viewBox="0 0 540 500" aria-hidden="true">
      <path d="M59 301C24 178 107 51 258 36C380 23 482 112 495 230C513 390 389 467 263 460C170 455 88 404 59 301Z" fill="#e6f0ff"/>
      <g fill="none" stroke-linecap="round" stroke-width="7" stroke="#598afa" transform="translate(-18 -16)"><path d="M94 111 66 92M113 88 100 59M80 137 51 132"/></g>
      <g transform="translate(22 -18)"><path d="M457 55Q463 84 483 89Q490 92 483 95Q462 100 458 127Q455 134 452 127Q447 101 425 97Q417 94 425 90Q447 84 451 55Q454 47 457 55Z" fill="#ffbf23"/>
      <path d="M494 119Q497 135 508 138Q512 140 508 142Q497 145 495 159Q493 164 491 159Q489 145 477 143Q473 141 477 139Q489 134 490 119Q492 115 494 119Z" fill="#ffcb39"/></g>
      <path d="M63 335 Q67 357 84 360Q90 363 84 366Q67 370 65 391Q62 397 59 391Q54 371 39 367Q32 364 39 361Q56 355 57 335Q60 329 63 335" fill="#35c797"/>
      <circle cx="420" cy="43" r="5" fill="#ffbe27"/><circle cx="90" cy="398" r="6" fill="#38c99e"/>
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
