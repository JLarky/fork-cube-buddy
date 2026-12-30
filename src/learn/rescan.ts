import { defaultPalette, hex } from '../palette'
import { icon, t } from '../ui'
import type { Live } from './live'
import type { Scan } from './live-readers'

export const scanInstruction = 'Turn your cube around slowly so I can see every side.'

export function rescanNavigation(live: Pick<Live, 'rescan' | 'rescanAction'> | undefined, action: string) {
  if (!live?.rescan) return false
  if (action.endsWith('-back') || ['prev', 'learn', 'leave-shuffle'].includes(action))
    return live.rescanAction('learn-cancel-scan')
  return action.startsWith('line-') || ['advance', 'play', 'edge-next', 'edge-did', 'grasp-done', 'hold-next', 'hold-done'].includes(action)
}

export function rescanKey(event: KeyboardEvent, cancel: () => void) {
  const { key, target } = event
  const back = key === 'Escape' || key === 'ArrowLeft'
  if (!back && key !== ' ' && key !== 'ArrowRight' && key !== 'Enter') return false
  const focus = target as HTMLElement
  if (focus.closest('dialog, input, select, textarea')) return true
  if (!back && key !== 'ArrowRight' && focus.closest('.live-tools button, .scan-progress + button')) return true
  event.preventDefault()
  if (!event.repeat && (back || key !== 'ArrowRight' && focus.closest('.learn-live [data-action=learn-rescan]'))) cancel()
  return true
}

// Six squares for the sides seen, and the button that starts and cancels it.
export class ScanCard {
  private progress = document.createElement('div')
  private link = document.createElement('button')
  private active = false
  private fallback?: number

  constructor(panel: Element) {
    this.progress.className = 'scan-progress'
    this.progress.innerHTML = defaultPalette.map(rgb => `<i style="--c:${hex(rgb)}"></i>`).join('')
    this.link.textContent = t('Scan side by side instead', 'Stattdessen Seite für Seite scannen')
    this.link.dataset.action = 'learn-side-scan'
    this.link.hidden = this.progress.hidden = true
    panel.append(this.progress, this.link)
  }

  show(scan?: Scan) {
    const active = !!scan, fallback = scan?.fallback
    if (active !== this.active) {
      this.active = active
      this.progress.hidden = !active
      this.link.hidden = true
      clearTimeout(this.fallback)
      if (active && !fallback) this.fallback = window.setTimeout(() => { this.link.hidden = false }, 20000)
    }
    if (active) Array.from(this.progress.children).forEach((square, i) => square.classList.toggle('filled', !!scan.sides?.[i]))
    if (fallback) {
      this.link.hidden = false
      this.link.dataset.action = fallback.action
      this.link.textContent = fallback.text
    }
    const button = document.querySelector<HTMLButtonElement>('.learn-live [data-action=learn-rescan]')
    if (!button) return
    const label = active ? t('Cancel', 'Abbrechen') : t('Re-scan', 'Neu scannen')
    if (button.textContent?.trim() !== label) button.innerHTML = icon('ScanLine') + ' ' + label
    button.setAttribute('aria-pressed', String(active))
  }

  dispose() { clearTimeout(this.fallback) }
}

export class ScanNotice {
  value?: string
  private dismiss?: number

  show(value: string, after: () => void, duration = 3500) {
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
