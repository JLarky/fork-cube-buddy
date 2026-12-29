import './learn.css'
import { sizeOf, turnBig } from '../big-moves'
import type { CubeOptions } from '../cube'
import { gripInstruction, instruction, type plan } from '../lessons'
import type { LayerMove, Move } from '../lines'
import { currentHold, correction, regraspTarget, type TurnsLive } from '../live-turns'
import { didIt, dock, ready, restCanvases, restViews, turnedBack, turnLetters } from '../turn-view'
import { back, icon, next, t } from '../ui'
import { PlaceEdge, letter, say } from './edge'
import { color, cubes, smallViews } from './hold'
import { inHold } from './in-hold'
import { cubeFound } from './big-live'
import { letterKey } from './learn'
import { local } from './method'
import { setupTitle, setupWords } from './hold-setup'

type Session = ReturnType<typeof plan>
type Show = (state: string, options: CubeOptions) => void

// Every shuffle of a big cube, and those that Learn v2 started, look and work
// like its lesson. The session and its keys are those of every shuffle.
export function mountShuffle(session: Session, turning: boolean, live: TurnsLive | undefined, show: Show, rescanned = false, finishSetup?: () => void) {
  const { progress: { index, route }, timeline, turns } = session
  const { move, undo, text, state: now = timeline[index] } = correction(session) ?? { move: turns[index].move as string }
  const big = sizeOf(now) > 3
  const hold = currentHold(session)
  const realign = turning ? regraspTarget(session) : undefined
  const target = realign ?? (turning && !text ? turns[index].targetHold : undefined)
  const state = big ? inHold(now, hold) : now
  const [top, front] = [...hold].map(color)
  const shown = local(hold, move) as Move | LayerMove
  const offset = route?.offset ?? 0
  const title = !turning || realign ? t('Hold it like this', 'Halte ihn so')
    : target ? gripInstruction(target) + ' ' + turnLetters(shown)
    : big ? instruction(shown) + ' ' + turnLetters(shown) : t(say(shown), instruction(shown)) + letter(shown)
  // One look at the hold, together with the first turn: seeing that is enough.
  const words = realign ? gripInstruction(realign) : text ?? (!turning || (route!.ask === index)
    ? t(`Look at the centers. Keep ${top} on top and ${front} in front.`, `Schau auf die Mitten: ${top} oben und ${front} vorne.`) : '')
  document.querySelector('main')!.innerHTML = `<section class="work learn shuffle${big ? ' white-line' : ''}">
    ${back(turning ? 'prev' : 'leave-shuffle')}
    <div class="learn-live">
      <button class="btn link" data-action="learn-rescan" aria-pressed="${!!live?.rescan}">${icon('ScanLine')} ${t('Re-scan', 'Neu scannen')}</button>
      <button class="btn link" data-action="live" aria-pressed="${!!live}">${icon('Camera')} Live</button></div>
    <div class="lesson-steps"><span>${icon('Shuffle', 16)}${t('Shuffle', 'Mischen')} · ${turning ? `${t('turn', 'Zug')} ${offset + Math.min(index + 1, turns.length)} ${t('of', 'von')} ${offset + turns.length}` : `${turns.length - index} ${t('turns', 'Züge')}`}</span></div>
    <h2>${finishSetup ? setupTitle() : title}</h2>${big ? `<p class="words"><span>${finishSetup ? setupWords() : words}</span></p>` : words ? `<p>${words}</p>` : ''}
    ${finishSetup && target ? `<small>${gripInstruction(target)}</small>` : ''}
    ${rescanned ? `<small role="status">${cubeFound()}</small>` : ''}
    ${big ? `<div class="cubes big-cubes"><div class="stage"><div id="model"></div></div>
      <div class="small-views${turning && !target && !finishSetup ? ' with-after' : ''}">${turning && !target && !finishSetup ? restViews() : ''}
        <figure class="behind"><canvas></canvas><figcaption>${t('From behind', 'Von hinten')}</figcaption></figure></div></div>` : cubes(true)}
    ${dock(turning ? next('advance', realign || finishSetup ? ready() : undo ? turnedBack() : didIt()) : next('play', ready()))}
    ${big ? '' : letterKey}</section>`
  const container = document.querySelector('.cubes')!
  live?.show(container, finishSetup)
  if (big) live?.showHands(container)
  if (target) {
    show(now, { orientation: target, carry: hold, steady: true, ...smallViews() })
    return
  }
  if (big) show(state, {
    steady: true, heads: true, move: turning && !finishSetup ? shown as Move : undefined, behind: smallViews().behind,
    after: turning && !finishSetup ? { state: turnBig(state, shown), ...restCanvases() } : undefined,
  })
  else {
    const turn = new PlaceEdge({ title, move: shown, pair: {} }, hold, { did() {}, back() {}, next() {} })
    show(state, { orientation: hold, heads: true, ...(turning ? turn.options(!!live) : { steady: true, ...smallViews() }) })
  }
  return finishSetup ? undefined : shown
}
