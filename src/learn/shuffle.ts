import './learn.css'
import { sizeOf, turnBig } from '../big-moves'
import type { CubeOptions } from '../cube'
import { instruction, type plan } from '../lessons'
import type { LayerMove, Move } from '../lines'
import type { TurnsLive } from '../live-turns'
import { didIt, dock, ready, restCanvases, restViews, turnedBack, turnLetters } from '../turn-view'
import { back, icon, next, t } from '../ui'
import { centerOf } from './big-visibility'
import { PlaceEdge, letter, say } from './edge'
import { color, cubes, smallViews } from './hold'
import { letterKey } from './learn'
import { local } from './method'

type Session = ReturnType<typeof plan>
type Show = (state: string, options: CubeOptions) => void

// A shuffle that Learn v2 started looks and works like its lesson. The
// session, its keys and pages are those of every shuffle.
export function mountShuffle({ progress: { index, route }, timeline, turns }: Session, turning: boolean, live: TurnsLive | undefined, show: Show) {
  const { move, undo, text, state = timeline[index] } = live?.task ?? { move: turns[index].move as string }
  const big = sizeOf(state) > 3
  const hold = route!.hold ?? 'UF'
  const [top, front] = [...(big ? centerOf(state, 'U') + centerOf(state, 'F') : hold)].map(color)
  const shown = big ? move : local(hold, move)
  const title = !turning ? t('Hold it like this', 'Halte ihn so')
    : big ? instruction(move as Move | LayerMove) + ' ' + turnLetters(move) : say(shown) + letter(shown)
  const words = turning ? text
    : t(`Look at the centers. Keep ${top} on top and ${front} in front.`, `Schau auf die Mitten: ${top} oben und ${front} vorne.`)
  document.querySelector('main')!.innerHTML = `<section class="work learn shuffle${big ? ' white-line' : ''}">
    ${back(turning ? 'prev' : 'leave-shuffle')}
    <div class="learn-live">
      <button class="btn link" data-action="learn-rescan" aria-pressed="${!!live?.rescan}">${icon('ScanLine')} ${t('Re-scan', 'Neu scannen')}</button>
      <button class="btn link" data-action="live" aria-pressed="${!!live}">${icon('Camera')} Live</button></div>
    <div class="lesson-steps"><span>${icon('Shuffle', 16)}${t('Shuffle', 'Mischen')} · ${turning ? `${t('turn', 'Zug')} ${index + 1} ${t('of', 'von')} ${turns.length}` : `${turns.length - index} ${t('turns', 'Züge')}`}</span></div>
    <h2>${title}</h2>${words ? `<p>${words}</p>` : ''}
    ${big ? `<div class="cubes big-cubes"><div class="stage"><div id="model"></div></div>
      <div class="small-views${turning ? ' with-after' : ''}">${turning ? restViews() : ''}
        <figure class="behind"><canvas></canvas><figcaption>${t('From behind', 'Von hinten')}</figcaption></figure></div></div>` : cubes(true)}
    ${dock(turning ? next('advance', undo ? turnedBack() : didIt()) : next('play', ready()))}
    ${big ? '' : letterKey}</section>`
  live?.show(document.querySelector('.cubes')!)
  if (big) return show(state, {
    steady: true, heads: true, move: turning ? move as Move : undefined, behind: smallViews().behind,
    after: turning ? { state: turnBig(state, move), ...restCanvases() } : undefined,
  })
  const turn = new PlaceEdge({ title, move: shown, pair: {} }, hold, { did() {}, back() {}, next() {} })
  show(state, { orientation: hold, heads: true, ...(turning ? turn.options(!!live) : { steady: true, ...smallViews() }) })
}
