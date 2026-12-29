import type { Quaternion } from 'three'
import type { CubeOptions } from '../cube'
import { back, icon, next, t } from '../ui'
import { centerCurrent, didIt, dock, ready, restCanvases, restViews, turnedBack } from '../turn-view'
import type { BigScreen } from './big-follow'
import { holdTitle } from './hold-setup'
import type { Live } from './live'
import { planMarkup } from './turns-left'

type Button = { action: string; label?: string }
export const advanceStep = (action: string, kind: 'hold' | 'turn' | 'undo' | 'continue'): Button => ({
  action, label: kind === 'hold' ? ready() : kind === 'turn' ? didIt() : kind === 'undo' ? turnedBack() : undefined,
})

type Views = { map?: string; tilted?: boolean; after?: string; extra?: string; realign?: boolean; marked?: number[] }
export function progressMap(pair?: boolean, tilted?: boolean, yellowCross?: boolean, yellowEdges?: boolean, yellowCorners?: boolean, twisting?: boolean): Views {
  return { tilted, map: twisting ? 'Twist corners progress' : yellowCorners ? 'Yellow corners progress' : yellowEdges ? 'Yellow edges progress'
    : yellowCross ? 'Yellow cross progress' : pair ? 'First two layers progress' : 'White cross progress' }
}

export type StepBody = {
  title: string
  plan?: string
  told?: boolean
  prompt?: string
  words?: string | string[]
  detail?: string
  views?: Views
  extra?: string
  advance?: Button
}

// Without a screen the camera stays on, but nothing counts. `half` is the way the
// big cube turns over on a screen about the hold, `finish` ends the start screen.
export type CameraStep = { live: Live; screen?: BigScreen; address: string; half?: Quaternion; finish?: () => void }
type Page = StepBody & {
  variant?: string
  back: string
  header: string
  controls: { on: boolean; scan: boolean; scanning?: boolean; toggle?: 'live' | 'learn-live'; extra?: string }
  turns?: { left: number; started: boolean }
  setupHold?: string
  state: string
  cube: CubeOptions
  camera?: CameraStep
  end?: string
}

function controls({ on, scan, scanning, toggle, extra = '' }: Page['controls']) {
  return `<div class="learn-live">
    ${scan ? `<button class="btn link" data-action="learn-rescan" aria-pressed="${!!scanning}">${icon('ScanLine')} ${t('Re-scan', 'Neu scannen')}</button>` : ''}
    ${toggle ? `<button class="btn link" data-action="${toggle}" aria-pressed="${on}">${icon('Camera')} Live</button>` : ''}${extra}</div>`
}

const stage = '<div class="stage"><div id="model"></div></div>'
function cubeViews(big: boolean, live: boolean, views?: Views) {
  if (!views) return live ? `<div class="cubes">${stage}</div>` : stage
  const behind = t('From behind', 'Von hinten')
  return `<div class="cubes${big ? ' big-cubes' : ''}${views.realign ? ' realign-hold' : ''}">
    ${views.tilted ? '<div class="small-views tilted"><figure><canvas></canvas><figcaption>Tilted</figcaption></figure></div>' : ''}
    ${stage}<div class="small-views${views.after ? ' with-after' : ''}">
      ${views.after ? restViews() : ''}
      <figure class="behind"><canvas></canvas><figcaption>${behind}</figcaption></figure>
      ${views.map ? `<figure class="cross-progress"><canvas></canvas><figcaption>${views.map}</figcaption></figure>` : ''}
      ${views.extra ?? ''}
    </div>
  </div>`
}

export function mountStep(root: Element, page: Page, show: (state: string, options: CubeOptions) => void) {
  const { turns, camera, views, setupHold } = page
  const big = page.state.length > 54
  const words = setupHold || page.words === undefined ? [] : [page.words].flat()
  root.innerHTML = `<section data-lesson-step class="work learn${page.variant ? ' ' + page.variant : ''}">
    ${back(page.back)}${controls(page.controls)}${page.header}
    ${planMarkup(setupHold ? undefined : big ? page.plan : page.plan || undefined, turns?.left, turns?.started, !setupHold && page.told)}
    <h2>${setupHold ? holdTitle(setupHold) : page.title}</h2>
    ${!setupHold && page.prompt ? `<strong class="find-action">${page.prompt}</strong>` : ''}
    ${words.map(word => big ? `<p class="words"><span>${word}</span></p>` : `<p>${word}</p>`).join('')}${setupHold ? '' : page.detail ?? ''}
    ${cubeViews(big, !!camera, views)}
    ${page.extra ?? ''}${page.advance ? dock(next(page.advance.action, setupHold ? ready() : page.advance.label)) : ''}${page.end ?? ''}
  </section>`
  root.querySelectorAll<HTMLElement>('.white-line .plan, .lesson-steps').forEach(centerCurrent)
  if (camera) {
    const container = root.querySelector('.cubes')!
    camera.live.show(container, camera, true)
  }
  const tileGrid = root.querySelector('.line-top .grid')
  for (const tile of views?.marked ?? []) tileGrid?.children[tile]?.classList.add('target')
  const canvas = (selector: string) => root.querySelector<HTMLCanvasElement>(selector) ?? undefined
  show(page.state, {
    ...page.cube,
    move: setupHold ? undefined : page.cube.move,
    tilted: canvas('.tilted canvas'), behind: canvas('.behind canvas'), progress: canvas('.cross-progress canvas'),
    after: views?.after ? { state: views.after, ...restCanvases() } : undefined,
  })
}

export function stepKey(section: Element, key: string) {
  return section.querySelector<HTMLButtonElement>(key === 'ArrowLeft' ? ':scope > .back' : ':scope > .dock .primary:not(:disabled)')
}
