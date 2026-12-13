import type { Trick } from './engine'
import { colorName, t } from './ui'

type Line = [en: string, de: string]

const upRight: Line = ['Right side up', 'Rechts hoch']
const upLeft: Line = ['Left side up', 'Links hoch']
const downRight: Line = ['Right side down', 'Rechts runter']
const downLeft: Line = ['Left side down', 'Links runter']
const slideLeft: Line = ['Top to the left', 'Oben nach links']
const slideRight: Line = ['Top to the right', 'Oben nach rechts']
const half: Line = ['Top halfway around', 'Oben halb herum']
// Keep the same three beats whenever a Burger turns up in a longer trick.
const right: Line[] = [['Burger: right side up', 'Burger: rechts hoch'], slideLeft, downRight]
const left: Line[] = [['Burger: left side up', 'Burger: links hoch'], slideRight, downLeft]
const reset: Line = ['Slide the top back', 'Oben zurück']
const open: Line = ['Open the trunk', 'Kofferraum auf']
const close: Line = ['Shut the trunk', 'Kofferraum zu']
const car: Line[] = [
  ['Away from the spot', 'Weg vom Ziel'],
  ['Spot goes up', 'Ziel hoch'],
  ['Back to the spot', 'Zurück zum Ziel'],
  ['Spot goes down', 'Ziel runter'],
  ['Drive forward', 'Auto vor'],
  open,
  ['Back up', 'Auto zurück'],
  close,
]
const fish: Line[] = [...right, slideLeft, upRight, half, downRight]
const twist: Record<string, Line> = {
  "R'": downRight,
  "D'": ['Bottom to the left', 'Unten nach links'],
  R: upRight,
  D: ['Bottom to the right', 'Unten nach rechts'],
}
const lift: Line = ['Lift the edge', 'Kante hoch']
const match: Line = ['Match the centers', 'Farben zu den Mitten']

const tricks: Record<string, { title: Line; beats: Line[] }> = {
  line_up: { title: ['Line up the cross', 'Kreuz ausrichten'], beats: [match] },
  free_edge: { title: ['Drop an edge', 'Kante absenken'], beats: [['All the way down', 'Ganz nach unten']] },
  lift: { title: ['Lift an edge', 'Kante anheben'], beats: [lift] },
  crane: {
    title: ['Crane', 'Kran'],
    beats: [['Hook the edge', 'Kante einhaken'], lift, ['Crane back', 'Kran zurück']],
  },
  make_room: { title: ['Make room', 'Platz machen'], beats: [lift, reset] },
  burger_right: { title: ['Right Burger', 'Burger rechts'], beats: right },
  burger_left: { title: ['Left Burger', 'Burger links'], beats: left },
  burger_triple: {
    title: ['Triple Burger', 'Dreifach-Burger'],
    beats: [...right, reset, ...right, reset, ...right],
  },
  tip_corner: {
    title: ['Tip the corner', 'Ecke kippen'],
    beats: [upLeft, half, ['Tip the corner', 'Ecke kippen'], ['Over its spot', 'Über den Platz'], ...left],
  },
  free_corner: { title: ['Free a corner', 'Ecke befreien'], beats: left },
  car_right: { title: ['Car to the right', 'Auto nach rechts'], beats: car },
  car_left: { title: ['Car to the left', 'Auto nach links'], beats: car },
  free_middle: { title: ['Free an edge', 'Kante befreien'], beats: car },
  bar: { title: ['Bar', 'Balken'], beats: [open, ...right, reset, close] },
  bar_inverse: {
    title: ['Bar backwards', 'Balken rückwärts'],
    beats: [open, slideLeft, upRight, slideRight, downRight, close],
  },
  fish: { title: ['Fish', 'Fisch'], beats: fish },
  fish_mirror: {
    title: ['Mirror Fish', 'Spiegelfisch'],
    beats: [...left, slideRight, upLeft, half, downLeft],
  },
  align: { title: ['Line up the edges', 'Kanten ausrichten'], beats: [match] },
  lrrl: {
    title: ['LRRL', 'LRRL'],
    beats: [
      downRight,
      slideLeft,
      downRight,
      slideRight,
      downRight,
      slideRight,
      downRight,
      slideLeft,
      ...right,
      downRight,
    ],
  },
  edge_swap: { title: ['Swap edges', 'Kanten tauschen'], beats: [...fish, slideLeft] },
  telephone: {
    title: ['Telephone', 'Telefon'],
    beats: [
      ['Send the 3 away', 'Die 3 geht weg'],
      ['Away twice', 'Zweimal weg'],
      ['Three times: an I', 'Dreimal weg: ein I'],
      ['I becomes L', 'Aus I wird L'],
      ['Tip the L forward', 'L nach vorne kippen'],
      ['Make a square', 'Ein Quadrat bauen'],
      ['Bring the L back', 'Das L kommt zurück'],
      ['L becomes I', 'Aus L wird I'],
      ['Twice up', 'Zweimal hoch'],
    ],
  },
  corner_cycle: {
    title: ['Corner carousel', 'Eckenkarussell'],
    beats: [slideLeft, upRight, slideRight, upLeft, slideLeft, downRight, slideRight, downLeft],
  },
  corner_cycle_inverse: {
    title: ['Reverse carousel', 'Karussell rückwärts'],
    beats: [upLeft, slideLeft, upRight, slideRight, downLeft, slideLeft, downRight, slideRight],
  },
  twists: { title: ['Twist the corners', 'Ecken drehen'], beats: [] },
  undo: { title: ['Undo trick', 'Trick zurück'], beats: [] },
}

export function trickTitle(id: string): string {
  return t(...tricks[id].title)
}

// Recognition clues on the cards describe the stickers, not instructions
// for a grip the child has not yet been asked to adopt.
export function clue(id: string) {
  const u = colorName('U')
  switch (id) {
    case 'line_up':
      return t('Right color, wrong side', 'Richtige Farbe, falsche Seite')
    case 'free_edge':
      return t('Stuck at the top', 'Oben fest')
    case 'lift':
      return t('Lift into the cross', 'Hoch ins Kreuz')
    case 'crane':
      return t(`${u} faces out`, `${u} zeigt nach außen`)
    case 'make_room':
      return t('Move a gap over', 'Die Lücke herholen')
    case 'burger_right':
      return t('Tuck it in on the right', 'Rechts einsetzen')
    case 'burger_left':
      return t('Tuck it in on the left', 'Links einsetzen')
    case 'burger_triple':
      return t(`${u} on top`, `${u} oben`)
    case 'tip_corner':
      return t('Turn it sideways first', 'Erst zur Seite kippen')
    case 'free_corner':
      return t('Stuck in the first layer', 'In der ersten Ebene fest')
    case 'free_middle':
      return t('Stuck in the middle', 'In der Mitte fest')
    case 'car_left':
    case 'car_right':
      return t('Park in the middle', 'In der Mitte parken')
    case 'lrrl':
      return t('Move three edges', 'Drei Kanten bewegen')
    case 'telephone':
      return t('Keep the top left corner', 'Oben links bleibt')
  }
}

export function trickHint(trick: Trick): string {
  const u = colorName('U')
  const d = colorName('D')
  switch (trick.id) {
    case 'line_up':
      return t(
        `${u} already points up. Turn the top until the edge’s other color matches its center.`,
        `${u} zeigt schon nach oben. Dreh oben, bis die zweite Farbe der Kante zur Mitte passt.`,
      )
    case 'free_edge':
      return t(
        'A top edge doesn’t match both centers. Drop it to the bottom for a fresh start.',
        'Eine Kante oben passt nicht zu beiden Mitten. Hol sie für einen neuen Versuch nach unten.',
      )
    case 'lift':
      return t(
        `Find an edge with ${u.toLowerCase()} on the side or underneath. Match its other color to the center and lift it into the cross.`,
        `Such eine Kante mit ${u} seitlich oder unten. Richte die andere Farbe an der Mitte aus und heb die Kante ins Kreuz.`,
      )
    case 'crane':
      return t(
        `Bottom edge with ${u.toLowerCase()} facing out? Hook it on the right and lift it into the cross.`,
        `Unten zeigt ${u} nach außen? Hak die Kante rechts ein und heb sie ins Kreuz.`,
      )
    case 'make_room':
      return t(
        `An edge with ${u.toLowerCase()} is in the middle row, away from its center. Bring its spot over, lift it and turn back.`,
        `Die Kante mit ${u} steckt in der Mitte, weit weg von ihrem Platz. Hol den Platz her, heb die Kante an und dreh zurück.`,
      )
    case 'burger_right':
    case 'burger_left': {
      const side = trick.id === 'burger_right' ? t('right', 'rechten') : t('left', 'linken')
      return t(
        `Line the corner up over its spot. ${u} faces your ${side} hand. That hand tucks the corner in!`,
        `Dreh die Ecke über ihren Platz. ${u} zeigt zu deiner ${side} Hand. Die setzt die Ecke ein!`,
      )
    }
    case 'burger_triple':
      return t(
        `${u} points up? Three right Burgers tuck the corner in. Slide the top back between Burgers.`,
        `${u} zeigt nach oben? Drei Burger rechts setzen die Ecke ein. Dazwischen oben zurückdrehen!`,
      )
    case 'tip_corner':
      return t(
        `${u} points up? Tip it to the side, then tuck the corner in with a left Burger.`,
        `${u} zeigt nach oben? Kipp die Ecke zur Seite und setz sie mit einem Burger links ein.`,
      )
    case 'free_corner':
      return t(
        'A corner is stuck the wrong way in the bottom row. A left Burger pops it out for another try.',
        'Eine Ecke steckt unten falsch drin. Ein Burger links holt sie für den nächsten Versuch heraus.',
      )
    case 'car_left':
    case 'car_right':
      return t(
        `Find a top edge without ${d.toLowerCase()}. Match the front color to its center. The top color shows where to park in the middle.`,
        `Such oben eine Kante ohne ${d}. Vorne muss die Farbe zur Mitte passen. Die Farbe oben zeigt dir den Parkplatz in der Mitte.`,
      )
    case 'free_middle':
      return t(
        'An edge is parked wrong in the middle. Drive another edge in to pop it out!',
        'Eine Kante parkt falsch in der Mitte. Fahr eine andere hinein, dann kommt sie raus!',
      )
    case 'bar':
      return t(
        `Ignore the corners. See a ${d.toLowerCase()} dot or a bar from left to right? Flip two edges to build the cross.`,
        `Ignorier die Ecken. Siehst du in ${d} einen Punkt oder einen Balken quer? Dreh zwei Kanten fürs Kreuz um.`,
      )
    case 'bar_inverse':
      return t(
        `Ignore the corners. Look for a ${d.toLowerCase()} dot or an L pointing left and back. Flip two edges for the cross.`,
        `Schau nur auf die Kanten. Ein Punkt oder ein L in ${d} nach links und hinten? Dreh zwei Kanten fürs Kreuz um.`,
      )
    case 'fish':
    case 'fish_mirror': {
      const eye = trick.id === 'fish' ? t('right', 'rechts') : t('left', 'links')
      return t(
        `A cross plus one corner makes a fish. With a ${d.toLowerCase()} eye on the front ${eye}, it fills the top. No fish yet? Make one!`,
        `Kreuz plus eine Ecke ergibt einen Fisch. Mit dem Auge in ${d} vorne ${eye} füllt er die Fläche. Noch kein Fisch? Bau einen!`,
      )
    }
    case 'align':
      return t(
        'The edges are in the right order. One turn matches all four to their centers!',
        'Die Reihenfolge der Kanten stimmt. Mit einem Zug passen alle vier zu ihren Mitten!',
      )
    case 'lrrl':
      return t(
        'Edges don’t match? After setup, the front edge stays. Left, right, right, left moves the other three.',
        'Kanten falsch? Nach dem Ausrichten bleibt die vordere stehen. Links, rechts, rechts, links bewegt die anderen drei.',
      )
    case 'edge_swap':
      return t(
        'Edges don’t match their centers? A Fish and one extra turn swap the front and left edges.',
        'Kanten passen nicht zu den Mitten? Ein Fisch und ein Zug mehr tauschen die Kanten vorne und links.',
      )
    case 'telephone':
      return t(
        `Picture a phone keypad on ${d.toLowerCase()}. The 3 is at the top right. The top left corner stays while the other three move.`,
        `Stell dir auf ${d} ein Telefon vor. Die 3 ist oben rechts. Die Ecke oben links bleibt, die drei anderen wechseln die Plätze.`,
      )
    case 'corner_cycle':
    case 'corner_cycle_inverse':
      return t(
        'Do the corners sit between their three colors? Keep the front right corner and move the other three.',
        'Sitzen die Ecken zwischen ihren drei Farben? Die Ecke vorne rechts bleibt, die anderen drei fahren Karussell.',
      )
    case 'twists':
      return t(
        `Right spots but ${d.toLowerCase()} faces sideways? Twist each corner at the front right. Keep going even if things look messy!`,
        `Die Plätze stimmen, aber ${d} zeigt zur Seite? Dreh jede Ecke vorne rechts. Mach weiter, auch wenn alles durcheinander aussieht!`,
      )
    case 'undo':
      return t(
        'Want to try another trick? Retrace the last one to get back to your choice.',
        'Lieber einen anderen Trick? Mach den letzten rückwärts, dann kannst du neu wählen.',
      )
    default:
      return ''
  }
}

export function trickBeat(trick: Trick, step: number): string {
  const setup = trick.setup ? trick.setup.split(' ').length : 0
  if (step <= setup) {
    if (trick.id === 'make_room') return t('Setup: bring the spot over', 'Vorbereitung: Platz herholen')
    if (trick.id === 'crane') return t('Setup: under the crane', 'Vorbereitung: unter den Kran')
    if (trick.goal === 'white_corner') return t('Setup: over its spot', 'Vorbereitung: über den Platz')
    if (trick.goal === 'middle_edge') return t('Setup: match the center', 'Vorbereitung: zur Mitte')
    return t('Setup: line it up', 'Vorbereitung: ausrichten')
  }
  const i = step - setup - 1
  if (trick.id === 'undo') return t('One turn back', 'Einen Zug zurück')
  if (trick.id === 'twists') {
    // Top turns separate the four-beat repeats and may align the final row.
    const moves = trick.moves.split(' ')
    if (moves[i][0] === 'U') {
      return i === moves.length - 1 ? t(...match) : t('Next corner', 'Nächste Ecke')
    }
    return t(...twist[moves[i]])
  }
  return t(...tricks[trick.id].beats[i])
}
