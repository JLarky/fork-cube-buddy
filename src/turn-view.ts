import { t } from './ui'

// The turn's letters, always shown on a big cube.
export const turnLetters = (move: string) => `<code class="turn-letters">${move.replace("'", '′')}</code>`

export const afterView = () =>
  `<figure class="after-turn"><canvas></canvas><figcaption>${t('After this turn', 'Nach diesem Zug')}</figcaption></figure>`
