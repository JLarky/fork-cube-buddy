import { t } from '../ui'

// Whether a move turns a layer (not empty / Find, and not a whole-cube x/y/z rotation).
export const isLayerTurn = (move: string | undefined) => !!move && !/^[xyz]/i.test(move.trim())

export function countLayerTurns(moves: string[], from = 0, skip?: (index: number) => boolean) {
  let count = 0
  for (let i = Math.max(0, from); i < moves.length; i++) {
    if (skip?.(i)) continue
    if (isLayerTurn(moves[i])) count++
  }
  return count
}

export function turnsLeftText(count: number, started: boolean) {
  if (count <= 0) return ''
  if (!started) return count === 1 ? t('1 turn', '1 Zug') : t(`${count} turns`, `${count} Züge`)
  return count === 1 ? t('1 turn left', 'noch 1 Zug') : t(`${count} turns left`, `noch ${count} Züge`)
}

function turnsLeftMarkup(count: number, started: boolean) {
  const text = turnsLeftText(count, started)
  return text ? `<span class="turns-left">${text}</span>` : ''
}

export function planMarkup(content?: string, count = 0, started = false, told = false) {
  const text = [content, turnsLeftMarkup(count, started)].filter(Boolean).join(' · ')
  return text || content !== undefined ? `<p class="plan${told ? ' told' : ''}">${text}</p>` : ''
}

export function applyTurnsLeft(section: HTMLElement, count: number, started: boolean) {
  const markup = turnsLeftMarkup(count, started)
  if (!markup) return
  const existing = section.querySelector('p.plan')
  if (existing) {
    if (!existing.querySelector('.turns-left')) existing.insertAdjacentHTML('beforeend', ` · ${markup}`)
    return
  }
  const heading = section.querySelector('h2')
  if (heading) heading.insertAdjacentHTML('beforebegin', planMarkup(undefined, count, started))
}
