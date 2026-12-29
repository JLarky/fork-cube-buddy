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

export function turnsLeftMarkup(count: number, started: boolean) {
  const text = turnsLeftText(count, started)
  return text ? `<span class="turns-left">${text}</span>` : ''
}

// Append the quiet turns-left label to an existing plan line, or add one before the heading.
export function withTurnsLeft(html: string, count: number | undefined, started: boolean) {
  if (count === undefined) return html
  const markup = turnsLeftMarkup(count, started)
  if (!markup) return html
  if (html.includes('<p class="plan">')) {
    return html.replace(/(<p class="plan">[\s\S]*?)(<\/p>)/, `$1 · ${markup}$2`)
  }
  return `<p class="plan">${markup}</p>${html}`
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
  if (heading) heading.insertAdjacentHTML('beforebegin', `<p class="plan">${markup}</p>`)
}
