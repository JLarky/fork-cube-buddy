import { back, next, t } from '../ui'
import type { Big } from '../size'
import { planAhead, planned } from './centers'

export const planningLesson = () => t('Planning your lesson…', 'Ich plane deine Lektion…')

// A 7×7 plan can take a second or more on a phone. Go on as soon as it's there, as
// long as it's still wanted: usually while this screen is up. Until then the button
// with this action says so. If it fails, that button tries again.
export function whenPlanned(start: string, n: Big, action: string, go: () => void, wanted?: () => boolean, failed = () => {}) {
  if (n === 5 || planned(start, n)) return go()
  const main = document.querySelector('main')!, screen = main.firstElementChild
  wanted ??= () => main.firstElementChild === screen
  const say = (words: string) => {
    const label = main.querySelector(`[data-action="${action}"]`)
    // Only the words: the icon beside them stays.
    const text = label && [...label.childNodes].find(node => node.nodeType === Node.TEXT_NODE)
    if (text) text.textContent = words
  }
  say(planningLesson())
  planAhead(start, n, () => wanted() && go(), true, error => {
    reportError(error)
    if (!wanted()) return
    failed()
    say(t('That didn’t work. Try again', 'Das hat nicht geklappt. Nochmal'))
  })
}

// The same for a link: there is no screen yet.
export function planLink(start: string, n: Big, go: () => void, backAction = 'home') {
  const main = document.querySelector('main')!
  main.innerHTML = `<section class="work planning">${back(backAction)}<h2 role="status">${planningLesson()}</h2></section>`
  const screen = main.firstElementChild!
  whenPlanned(start, n, '', go, undefined, () => {
    screen.querySelector('h2')!.textContent = t('I couldn’t plan this lesson.', 'Ich konnte diese Lektion nicht planen.')
    screen.insertAdjacentHTML('beforeend', next('plan-again', t('Try again', 'Nochmal')))
    screen.querySelector('[data-action=plan-again]')!.addEventListener('click', () => planLink(start, n, go, backAction))
  })
}
