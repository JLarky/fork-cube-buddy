import { t } from './ui'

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
