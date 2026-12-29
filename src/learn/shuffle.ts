import './learn.css'
import { sizeOf, turnBig } from '../big-moves'
import type { CubeOptions } from '../cube'
import { gripInstruction, instruction, type plan } from '../lessons'
import type { LayerMove, Move } from '../lines'
import { currentHold, correction, regraspTarget, type TurnsLive } from '../live-turns'
import { turnLetters } from '../turn-view'
import { icon, t } from '../ui'
import { PlaceEdge, letter, say } from './edge'
import { color } from './hold'
import { inHold } from './in-hold'
import { cubeFound } from './live'
import { letterKey } from './learn'
import { local } from './method'
import { advanceStep, mountStep, progressMap } from './step-page'

type Session = ReturnType<typeof plan>
type Show = (state: string, options: CubeOptions) => void

// Shuffles use the same camera session and controls as Learn v2.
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
  const played = turning && !target && !finishSetup
  const turn = big || !turning || target ? undefined
    : new PlaceEdge({ title, move: shown, pair: {} }, hold, { did() {}, back() {}, next() {} })
  mountStep(document.querySelector('main')!, {
    variant: big ? 'shuffle white-line' : 'shuffle', back: turning ? 'prev' : 'leave-shuffle',
    controls: { on: !!live, scan: true, scanning: live?.rescan, toggle: 'live' },
    header: `<div class="lesson-steps"><span>${icon('Shuffle', 16)}${t('Shuffle', 'Mischen')} · ${turning ? `${t('turn', 'Zug')} ${offset + Math.min(index + 1, turns.length)} ${t('of', 'von')} ${offset + turns.length}` : `${turns.length - index} ${t('turns', 'Züge')}`}</span></div>`,
    title, setupHold: finishSetup ? target ?? hold : undefined,
    words: finishSetup || !big && !words ? undefined : words,
    detail: rescanned && (!big || !live) ? `<small role="status">${cubeFound()}</small>` : '',
    views: big ? { after: played ? turnBig(state, shown) : undefined } : progressMap(true),
    advance: advanceStep(turning ? 'advance' : 'play', !turning || realign || finishSetup ? 'hold' : undo ? 'undo' : 'turn'),
    state: target ? now : state,
    cube: target ? { orientation: target, carry: hold, steady: true }
      : big ? { steady: true, heads: true, move: played ? shown : undefined }
      : { orientation: hold, heads: true, steady: true, ...turn?.options(!!live) },
    camera: live?.cameraStep(finishSetup), end: big ? '' : letterKey,
  }, show)
  return target || finishSetup ? undefined : shown
}
