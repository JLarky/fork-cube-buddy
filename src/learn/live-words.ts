import type { Big } from '../size'
import { colorName, t } from '../ui'
import type { BigScreen, Read } from './big-follow'
import type { Decision } from './follow-camera'
import { holdTitle } from './hold-setup'
import { scanInstruction } from './rescan'
import { tipWords } from './side-words'
import { slipWords } from './slip-words'

// What a reader knows now. Live adds what it knows itself.
export type Facts = Partial<Omit<Read, 'status'>> & {
  status?: Read['status'] | Decision['status']
  manual?: boolean // the button is the way to go on
  strange?: boolean // it's another cube
  needsHold?: boolean
  help?: string
}
type Known = Facts & { failed: boolean; notice?: string; trouble?: string; screen?: BigScreen; goal: string }

const spoken = (hold: string) => [...hold].map(colorName)

export const cubeFound = () => t(
  'I know your cube again. We’ll go on from here.', 'Ich kenne deinen Würfel wieder. Von hier geht’s weiter.')
export const scanHelp = () => t(scanInstruction, 'Dreh den Würfel langsam, damit ich alle Seiten sehe.')
export const notExpected = () => t("This isn't the cube I expect. Turn it around so I can see all sides.", 'Ich erkenne den Würfel nicht. Dreh ihn, damit ich alle Seiten sehe.')
export const enterColors = () => t('No camera. Enter the colors to continue.', 'Keine Kamera. Gib die Farben ein.')

function askWords({ show, beside, different }: Facts) {
  const [side, other] = [show!, beside ?? show!].map(colorName)
  const why = different ? t('Your cube looks different.', 'Dein Würfel sieht anders aus.') : t('You turned your own way.', 'Du hast anders gedreht.')
  return why + ' ' + (beside
    ? t(`Show me the ${side.toLowerCase()} and the ${other.toLowerCase()} center together.`, `Zeig mir die Mitten in ${side} und ${other} zusammen.`)
    : t(`Show me the side with the ${side.toLowerCase()} center.`, `Zeig mir die Seite mit ${side} in der Mitte.`))
}

// The one line below the camera picture. What comes first counts.
export function liveWords(f: Known): string {
  const { status, show, screen } = f, [top, front] = spoken(f.goal)
  if (f.failed) return t('No camera. You can still use the buttons.', 'Keine Kamera. Du kannst die Schaltflächen weiterhin benutzen.')
  if (f.notice) return f.notice
  if (f.unknown) return t('These sides don’t match a turn I know. Re-scan the cube.', 'Diese Seiten passen zu keiner bekannten Zugfolge. Scanne den Würfel neu.')
  if (f.needsHold) return holdTitle(f.goal)
  if (status === 'lost' && show) return askWords(f)
  if (f.different) return t('Your cube looks different. Show it again or re-scan.', 'Dein Würfel sieht anders aus. Zeig ihn noch einmal oder scanne neu.')
  if (f.tip) return tipWords(f.tip)
  if (f.trouble && (status === 'watching' || status === 'checking')) return f.trouble
  if (f.help && !f.slip && status !== 'back' && status !== 'done') return f.help
  switch (status) {
    case undefined: return t('Camera on. I’ll check your turns.', 'Kamera an. Ich prüfe deine Züge.')
    case 'camera': return t('Hold your cube up to the camera.', 'Halte den Würfel vor die Kamera.')
    case 'baseline': return t('Show me your cube for a moment.', 'Zeig mir kurz deinen Würfel.')
    case 'confirm': return t('Confirm the hold once so I can learn your view.', 'Bestätige die Haltung einmal, damit ich deine Sicht kenne.')
    case 'lost': return t('I lost track. Show me a few sides or re-scan.', 'Ich sehe den Stand nicht mehr. Zeig mir ein paar Seiten oder scanne neu.')
    case 'slip': return slipWords(f.slip!, Math.sqrt(screen!.state.length / 6) as Big, screen!.move)
    case 'done': return screen!.state.match(/(.)\1*/g)!.length === 6
      ? t('You solved the cube!', 'Du hast den Würfel gelöst!') : t('All done!', 'Alles fertig!')
    case 'tilt': return f.top ? t('Show the turned side and the top together.', 'Zeig die gedrehte Seite und die Oberseite zusammen.')
      : t('Tilt the cube so I can see two sides and their edges.', 'Neige den Würfel, damit ich zwei Seiten und ihre Kanten sehe.')
    case 'checking': return t('Checking…', 'Prüfe…')
    case 'got': return t('Got it!', 'Erkannt!')
    case 'hold': return t(`Turn the whole cube: ${top.toLowerCase()} on top, ${front.toLowerCase()} facing you.`,
      `Dreh den ganzen Würfel: ${top} oben, ${front} zu dir.`)
    case 'back': return screen!.move
      ? t('This turn is already done. Turn it back, or go on with Space.', 'Diesen Zug hast du schon gemacht. Dreh ihn zurück oder mach mit der Leertaste weiter.')
      : t('You already hold it like this. Go on with Space.', 'So hältst du ihn schon. Mach mit der Leertaste weiter.')
  }
  return show ? t(`Show the side with the ${colorName(show).toLowerCase()} center.`, `Zeig die Seite mit ${colorName(show)} in der Mitte.`)
    : t('Watching your turn.', 'Ich beobachte deine Drehung.')
}
