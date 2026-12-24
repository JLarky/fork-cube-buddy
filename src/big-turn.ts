import { parse } from './big-moves'
import { t } from './ui'

// Plain-language layer count + crisp little bar drawing showing which layers of
// a 5×5 or 7×7 move together (including single inner slices like 2R or 3R).
export function layerBadge(move: string, n: number): string {
  const turn = parse(move, n)
  if (!turn || turn.depths.length >= n) return ''
  const { face, depths } = turn
  const count = depths.length
  const inner = count === 1 && depths[0] > 0
  const label = inner
    ? t('1 inner layer', '1 innere Ebene')
    : count === 1
      ? t('1 layer', '1 Ebene')
      : t(`${count} layers`, `${count} Ebenen`)
  const active = (i: number) =>
    face === 'L' || face === 'U' || face === 'F' ? depths.includes(i) : depths.includes(n - 1 - i)
  return `<span class="layer-badge" data-face="${face}" data-layers="${count}">${bars(face, n, active)}<span>${label}</span></span>`
}

function bars(face: string, n: number, active: (i: number) => boolean): string {
  const on = '#ffda32'
  const off = '#4d4c55'
  const pad = 2
  const indices = Array.from({ length: n }, (_, i) => i)
  const lit = indices.filter(active)
  const first = lit[0]
  const last = lit.at(-1)!

  if (face === 'U' || face === 'D') {
    const barW = 24
    const barH = n === 7 ? 2.6 : 3.4
    const gap = n === 7 ? 1.5 : 2
    const step = barH + gap
    const w = barW + pad * 2
    const h = n * barH + (n - 1) * gap + pad * 2
    const group =
      lit.length > 1
        ? `<rect x="${pad - 1.5}" y="${pad + first * step - 1.2}" width="${barW + 3}" height="${(last - first) * step + barH + 2.4}" rx="2.5" fill="rgba(255,218,50,0.14)" stroke="rgba(255,218,50,0.55)" stroke-width="1"/>`
        : ''
    const rects = indices
      .map(
        (i) =>
          `<rect x="${pad}" y="${(pad + i * step).toFixed(2)}" width="${barW}" height="${barH}" rx="1.1" fill="${active(i) ? on : off}"/>`,
      )
      .join('')
    return `<svg class="layer-bars" viewBox="0 0 ${w} ${h.toFixed(2)}" width="${w}" height="${Math.round(h)}" aria-hidden="true">${group}${rects}</svg>`
  }

  if (face === 'F' || face === 'B') {
    // Stepped front-to-back bars: leftmost sits lower (front), rightmost sits higher (back),
    // matching the 3D cube's front-left to back-right depth angle.
    const barW = n === 7 ? 3.8 : 5
    const gap = n === 7 ? 2.2 : 2.6
    const barH = 15
    const stepX = barW + gap
    const stepY = n === 7 ? 1.15 : 1.5
    const w = n * barW + (n - 1) * gap + pad * 2
    const h = barH + (n - 1) * stepY + pad * 2
    const yOf = (i: number) => pad + (n - 1 - i) * stepY
    const rects = indices
      .map(
        (i) =>
          `<rect x="${(pad + i * stepX).toFixed(2)}" y="${yOf(i).toFixed(2)}" width="${barW}" height="${barH}" rx="1.2" fill="${active(i) ? on : off}"/>`,
      )
      .join('')
    return `<svg class="layer-bars" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}" width="${Math.round(w)}" height="${Math.round(h)}" aria-hidden="true">${rects}</svg>`
  }

  // R / L: vertical bars side by side.
  const barW = n === 7 ? 3.8 : 5
  const gap = n === 7 ? 2.2 : 2.6
  const barH = 20
  const step = barW + gap
  const w = n * barW + (n - 1) * gap + pad * 2
  const h = barH + pad * 2
  const group =
    lit.length > 1
      ? `<rect x="${(pad + first * step - 1.3).toFixed(2)}" y="${pad - 1.4}" width="${((last - first) * step + barW + 2.6).toFixed(2)}" height="${barH + 2.8}" rx="2.5" fill="rgba(255,218,50,0.14)" stroke="rgba(255,218,50,0.55)" stroke-width="1"/>`
      : ''
  const rects = indices
    .map(
      (i) =>
        `<rect x="${(pad + i * step).toFixed(2)}" y="${pad}" width="${barW}" height="${barH}" rx="1.2" fill="${active(i) ? on : off}"/>`,
    )
    .join('')
  return `<svg class="layer-bars" viewBox="0 0 ${w.toFixed(2)} ${h}" width="${Math.round(w)}" height="${h}" aria-hidden="true">${group}${rects}</svg>`
}
