import type { Fix } from './learn/big-live'
import { next, t } from './ui'

// The main button has two names, and always the same place.
export const ready = () => t('Ready', 'Bereit')
export const didIt = () => t('I did it!', 'Geschafft!')
export const turnedBack = () => t('Turned back', 'Zurückgedreht')
export const dock = (button: string, before = '') => `<div class="dock">${before}${button}</div>`

// Scroll a row of steps or letters so that the current one is in its middle.
export function centerCurrent(row: HTMLElement) {
  const current = row.querySelector<HTMLElement>('[aria-current]')
  if (!current) return
  const [at, box] = [current, row].map((e) => e.getBoundingClientRect())
  row.scrollLeft += at.left + at.width / 2 - box.left - box.width / 2
}

// The turn's letters, always shown on a big cube.
export const turnLetters = (move: string) => `<code class="turn-letters">${move.replace("'", '′')}</code>`

const view = (name: string, caption: string) =>
  `<figure class="${name}"><canvas></canvas><figcaption>${caption}</figcaption></figure>`
export const restViews = () =>
  view('after-turn', t('After this turn', 'Nach diesem Zug')) + view('before-turn', t('Before this turn', 'Vor diesem Zug'))
export const restCanvases = () => ({
  canvas: document.querySelector<HTMLCanvasElement>('.after-turn canvas')!,
  before: document.querySelector<HTMLCanvasElement>('.before-turn canvas')!,
})

// When Live saw another turn, the screen shows the way back. Only after that
// does the turn itself count, unless the way back leads to it.
export const fixWords = (kind: Fix['kind']) =>
  kind === 'extra' ? t('One layer too many. Turn just that layer back.', 'Eine Ebene zu viel. Dreh nur diese Ebene zurück.')
  : kind === 'missing' ? t('One layer too few. Turn just the missing layer.', 'Eine Ebene zu wenig. Dreh nur die fehlende Ebene.')
  : kind === 'half' ? t('That was a half turn. Go back once.', 'Das war eine halbe Drehung. Dreh einmal zurück.')
  : kind === 'back' ? t('You already did this turn. Turn it back first.', 'Diesen Zug hast du schon gemacht. Dreh ihn erst zurück.')
  : kind === 'after' ? t('One turn too many. Turn it back, and we go on.', 'Ein Zug zu viel. Dreh ihn zurück, dann geht’s weiter.')
  : t('Turn it back first, then try again.', 'Dreh das erst zurück, dann nochmal.')
export const fixButton = (kind: Fix['kind']) =>
  kind === 'half' || kind === 'extra' || kind === 'missing' ? undefined
  : kind === 'back' ? next('line-next', t('Go on', 'Weiter'))
  : next('learn-undone', turnedBack())
