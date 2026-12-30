import { defaultPalette, hex } from '../palette'
import type { RGB } from '../engine'
import type { Recording } from './record'
import { icon, t } from '../ui'

export const scanInstruction = 'Turn your cube around slowly so I can see every side.'
export const rescanLabel = (active: boolean) => active ? t('Cancel', 'Abbrechen') : t('Re-scan', 'Neu scannen')

export function rescanAction(name: string, active: boolean) {
  if (name === 'learn-rescan') return !active
  if (name === 'learn-cancel-scan') return false
}

export function rescanKey(key: string) {
  if (key === 'Escape' || key === 'ArrowLeft') return 'learn-cancel-scan'
  if (key === ' ' || key === 'ArrowRight' || key === 'Enter') return 'stay'
}

type ScanEvent = { rescan: 'started' | 'cancelled' } | { rescan: 'accepted'; scanned: string; palette: RGB[] }
export function recordScan(recording: Recording | undefined, event: ScanEvent | { scanned: string }) {
  recording?.add(event)
}

// The two readers collect different data, but show the same six progress squares.
export class ScanCard {
  private progress = document.createElement('div')
  private link = document.createElement('button')
  private active = false
  private fallback?: number

  constructor(panel: Element) {
    this.progress.className = 'scan-progress'
    this.progress.innerHTML = defaultPalette.map(rgb => `<i style="--c:${hex(rgb)}"></i>`).join('')
    this.link.textContent = 'Scan side by side instead'
    this.link.dataset.action = 'learn-side-scan'
    this.link.hidden = this.progress.hidden = true
    panel.append(this.progress, this.link)
  }

  update(active: boolean, sides?: ArrayLike<unknown>, fallback?: { action: string; text: string }) {
    if (active !== this.active) {
      this.active = active
      this.progress.hidden = !active
      this.link.hidden = true
      clearTimeout(this.fallback)
      if (active && !fallback) this.fallback = window.setTimeout(() => { this.link.hidden = false }, 20000)
      document.querySelector('[data-action=learn-rescan]')?.setAttribute('aria-pressed', String(active))
    }
    if (active) Array.from(this.progress.children).forEach((square, i) => square.classList.toggle('filled', !!sides?.[i]))
    if (fallback) {
      this.link.hidden = false
      this.link.dataset.action = fallback.action
      this.link.textContent = fallback.text
    }
  }

  button(active: boolean) {
    const button = document.querySelector<HTMLButtonElement>('.learn-live [data-action=learn-rescan]')
    if (!button) return
    const label = rescanLabel(active)
    if (button.textContent?.trim() !== label)
      button.innerHTML = icon('ScanLine') + ' ' + label
    button.setAttribute('aria-pressed', String(active))
  }

  dispose() { clearTimeout(this.fallback) }
}

export class ScanNotice<T> {
  value?: T
  private dismiss?: number

  show(value: T, after: () => void, duration = 3500) {
    this.clear()
    this.value = value
    this.dismiss = window.setTimeout(() => {
      this.value = undefined
      after()
    }, duration)
  }

  clear() {
    clearTimeout(this.dismiss)
    this.value = undefined
  }
}
