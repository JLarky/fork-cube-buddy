import { back, t } from '../ui'
import type { Big } from '../size'
import { planAhead, planned } from './centers'

// A 7×7 plan can take a second or more on a phone. Go on as soon as it's there,
// unless the learner went somewhere else, and keep the page alive until then.
const HURRY = 40 // ms at once, as there is nothing else to do
export function whenPlanned(start: string, n: Big, go: () => void) {
  if (n === 5 || planned(start, n)) return go()
  const main = document.querySelector('main')!, screen = main.firstElementChild
  const words = t('Planning your lesson…', 'Ich plane deine Lektion…')
  const button = main.querySelector('.primary:not(:disabled) span, .primary:not(:disabled)')
  if (button) button.textContent = words
  planAhead(start, n, () => main.firstElementChild === screen && go(), HURRY)
}

// The same for a link: there is no screen yet.
export function planLink(start: string, n: Big, go: () => void) {
  document.querySelector('main')!.innerHTML = `<section class="work">${back('home')}<h2 role="status">${
    t('Planning your lesson…', 'Ich plane deine Lektion…')}</h2></section>`
  whenPlanned(start, n, go)
}
