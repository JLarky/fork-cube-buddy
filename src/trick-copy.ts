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
// Keep the same three beats whenever a three-move trigger turns up in a longer trick.
const right: Line[] = [['Trigger: right side up', 'Burger: rechts hoch'], slideLeft, downRight]
const left: Line[] = [['Trigger: left side up', 'Burger: links hoch'], slideRight, downLeft]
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

// Titles can be algorithm names, teaching mnemonics or just actions. See
// TRICKS.md for sources and the exact sequences in the example grip.
const tricks: Record<string, { title: Line; beats: Line[]; nameNote?: Line }> = {
  line_up: { title: ['Line up the cross', 'Kreuz ausrichten'], beats: [match] },
  free_edge: { title: ['Drop an edge', 'Kante absenken'], beats: [['All the way down', 'Ganz nach unten']] },
  lift: { title: ['Lift an edge', 'Kante anheben'], beats: [lift] },
  crane: {
    title: ['Lift a sideways edge', 'Seitliche Kante anheben'],
    beats: [upRight, lift, downRight],
  },
  make_room: { title: ['Make room', 'Platz machen'], beats: [lift, reset] },
  burger_right: {
    title: ['Right Trigger', 'Burger rechts'],
    beats: right,
    nameNote: [
      'The German guide from Moms Blog calls it “Burger”. Hold the cube like one!',
      'Halte den Würfel wie einen Burger. Auf Englisch heißt dieser Dreierzug „Right Trigger“.',
    ],
  },
  burger_left: {
    title: ['Left Trigger', 'Burger links'],
    beats: left,
    nameNote: [
      'The German guide from Moms Blog calls it “Burger”. Hold the cube like one!',
      'Halte den Würfel wie einen Burger. Auf Englisch heißt dieser Dreierzug „Left Trigger“.',
    ],
  },
  burger_triple: {
    title: ['Repeat the trigger', 'Burger wiederholen'],
    beats: [...right, reset, ...right, reset, ...right],
  },
  tip_corner: {
    title: ['Tip the corner', 'Ecke kippen'],
    beats: [upLeft, half, ['Tip the corner', 'Ecke kippen'], ['Over its spot', 'Über den Platz'], ...left],
  },
  free_corner: { title: ['Free a corner', 'Ecke befreien'], beats: left },
  car_right: {
    title: ['Right insert', 'Auto nach rechts'],
    beats: car,
    nameNote: [
      'Moms Blog calls this “Auto”. Imagine parking a car on the right.',
      '„Auto“ ist eine Merkhilfe: Du parkst die Kante rechts ein. Auf Englisch: „Right insert“.',
    ],
  },
  car_left: {
    title: ['Left insert', 'Auto nach links'],
    beats: car,
    nameNote: [
      'Moms Blog calls this “Auto”. Imagine parking a car on the left.',
      '„Auto“ ist eine Merkhilfe: Du parkst die Kante links ein. Auf Englisch: „Left insert“.',
    ],
  },
  free_middle: { title: ['Free an edge', 'Kante befreien'], beats: car },
  bar: {
    title: ['Line algorithm', 'Balken-Move'],
    beats: [open, ...right, reset, close],
    nameNote: [
      'In the German guide from Moms Blog, “Balken” means the line across the top.',
      'Der Balken ist die Linie oben auf dem Würfel. Auf Englisch heißt sie „line“.',
    ],
  },
  bar_inverse: {
    title: ['L algorithm', 'L-Algorithmus'],
    beats: [open, slideLeft, upRight, slideRight, downRight, close],
    nameNote: ['This is the line algorithm in reverse.', 'Das ist der Balken-Move rückwärts.'],
  },
  fish: {
    title: ['Sune', 'Sune (Fisch)'],
    beats: fish,
    nameNote: [
      'Sune is the name of the moves. The fish is the shape to look for on top.',
      'Sune heißt die Zugfolge. Der Fisch ist das Muster, das du oben suchst.',
    ],
  },
  fish_mirror: {
    title: ['Left Sune', 'L-Sune'],
    beats: [...left, slideRight, upLeft, half, downLeft],
    nameNote: [
      'This is Sune in a mirror. It solves the fish pattern called Anti-Sune.',
      'Das ist Sune im Spiegel. Damit löst du das Fischmuster namens Anti-Sune.',
    ],
  },
  align: { title: ['Line up the edges', 'Kanten ausrichten'], beats: [match] },
  lrrl: {
    title: ['Ub perm', 'Ub-Perm (LRRL)'],
    nameNote: [
      'LRRL is a reminder from Moms Blog for the first four top turns: left, right, right, left.',
      'LRRL ist die Merkhilfe für die ersten vier Drehungen oben: links, rechts, rechts, links.',
    ],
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
  edge_swap: { title: ['Sune + U', 'Sune + U'], beats: [...fish, slideLeft] },
  telephone: {
    title: ['Ab perm', 'Ab-Perm (Telefon)'],
    nameNote: [
      'Moms Blog calls this “Telefon”. Picture a phone keypad on the front, with 3 at the top right.',
      '„Telefon“ ist die Merkhilfe. Stell dir vorne die Telefontasten vor. Die 3 sitzt oben rechts.',
    ],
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
    title: ['U + Niklas', 'U + Niklas'],
    nameNote: [
      'The first turn slides the top left. The next seven moves are called Niklas.',
      'Der erste Zug schiebt die obere Reihe nach links. Die nächsten sieben Züge heißen Niklas.',
    ],
    beats: [slideLeft, upRight, slideRight, upLeft, slideLeft, downRight, slideRight, downLeft],
  },
  corner_cycle_inverse: {
    title: ['Left Niklas + U′', 'Niklas links + U′'],
    nameNote: [
      'Start with the left-handed Niklas. The last slide to the right completes the reverse of U + Niklas.',
      'Starte mit Niklas für die linke Hand. Mit dem letzten Schub nach rechts machst du „U + Niklas“ rückgängig.',
    ],
    beats: [upLeft, slideLeft, upRight, slideRight, downLeft, slideLeft, downRight, slideRight],
  },
  twists: { title: ['Twist the corners', 'Ecken drehen'], beats: [] },
  undo: { title: ['Undo trick', 'Trick zurück'], beats: [] },
}

export function trickTitle(id: string): string {
  return t(...tricks[id].title)
}

// The card says what this option buys us on this cube. The longer explanation
// teaches the general case, independent of the child's particular setup turn.
export function trickInfo({ id, finishes }: Trick) {
  const u = colorName('U'),
    d = colorName('D')
  const top = u.toLowerCase(),
    last = d.toLowerCase()
  const nameNote = tricks[id].nameNote
  const info = (purpose: Line, why: Line, spot: Line, how: Line) => ({
    nameNote: nameNote ? t(...nameNote) : '',
    purpose: t(...purpose),
    why: t(...why),
    spot: t(...spot),
    how: t(...how),
  })
  switch (id) {
    case 'line_up':
      return info(
        ['Match the cross to the sides', 'Kreuz an den Seiten ausrichten'],
        [
          'A cross needs matching side colors too. Turn the top only if no other arm matches yet.',
          'Beim Kreuz müssen auch die Seitenfarben passen. Dreh oben nur, wenn noch kein Arm passt.',
        ],
        [
          `${u} faces up, but the side color is over the wrong center.`,
          `${u} zeigt nach oben, aber die zweite Farbe sitzt über der falschen Mitte.`,
        ],
        [
          'Turn just the top until the two colors on the side match.',
          'Dreh nur die obere Reihe, bis die beiden Farben an der Seite gleich sind.',
        ],
      )
    case 'free_edge':
      return info(
        ['Free a stuck arm of the cross', 'Eine falsche Kreuzkante befreien'],
        [
          'At the bottom you can move this edge under its own center without breaking the other arms.',
          'Unten kannst du die Kante unter ihre Mitte schieben. Die anderen Arme bleiben stehen.',
        ],
        [
          `A ${top} edge is flipped or in the wrong spot on top.`,
          `Oben sitzt eine Kante mit ${u} verkehrt herum oder am falschen Platz.`,
        ],
        [
          `Put a bottom edge without ${top} below it. Turn that side halfway around.`,
          `Schieb eine Kante ohne ${u} darunter. Dreh diese Seite eine halbe Runde.`,
        ],
      )
    case 'lift':
      return info(
        ['Add an arm to the cross', 'Einen Arm ans Kreuz setzen'],
        [
          'Once the side color lines up, this edge can go straight home. The other arms stay put.',
          'Passt die Seitenfarbe zur Mitte, kann die Kante direkt ins Kreuz. Die anderen Arme bleiben stehen.',
        ],
        [
          `Find ${top} underneath or in the middle row. Its other color belongs on the front.`,
          `Such ${u} unten oder in der mittleren Reihe. Die andere Farbe gehört nach vorne.`,
        ],
        [
          'Line up the other color. Turn the front halfway from below, or a quarter turn from the side.',
          'Richte die zweite Farbe aus. Von unten geht es eine halbe Drehung hoch, von der Seite eine Vierteldrehung.',
        ],
      )
    case 'crane':
      return info(
        ['Lift a sideways edge into the cross', 'Seitliche Kante ins Kreuz heben'],
        [
          `A straight lift would leave ${top} facing sideways. Turning the right side first lets you lift it with the front.`,
          `Direkt hochgedreht würde ${u} seitlich bleiben. Dreh erst rechts, dann kannst du die Kante vorne anheben.`,
        ],
        [
          `Look for a bottom edge with ${top} facing out, not down.`,
          `Such unten eine Kante, bei der ${u} nach außen statt nach unten zeigt.`,
        ],
        [
          'Park it on the right. Hook it with the right side, lift with the front, then put the right side back.',
          'Parke die Kante rechts. Rechts einhaken, vorne anheben, rechts zurückdrehen.',
        ],
      )
    case 'make_room':
      return info(
        ['Add an arm without losing another', 'Eine Kante ins Kreuz schieben'],
        [
          'Lifting here would put the edge in the wrong spot. Bring its own gap to it first.',
          'Direkt hoch wäre der falsche Platz. Hol erst die passende Lücke zur Kante.',
        ],
        [
          `A ${top} edge is in the middle row, away from its matching center.`,
          `Eine Kante mit ${u} steckt in der mittleren Reihe, weit weg von ihrer Mitte.`,
        ],
        [
          'Turn the top to bring the gap over. Lift the edge, then undo the top turn.',
          'Dreh die Lücke oben her. Heb die Kante hinein und dreh oben wieder zurück.',
        ],
      )
    case 'burger_right':
    case 'burger_left': {
      const rightHand = id === 'burger_right'
      return info(
        ['Fit a corner without breaking the cross', 'Ecke einsetzen, Kreuz behalten'],
        [
          'The corner belongs between its three centers. This three-move trigger puts it there and brings the cross back.',
          'Die Ecke gehört zwischen ihre drei Mitten. Der Burger setzt sie ein und bringt das Kreuz zurück.',
        ],
        rightHand
          ? [
              `Put the corner above its home. ${u} faces your right hand.`,
              `Dreh die Ecke über ihren Platz. ${u} zeigt zur rechten Hand.`,
            ]
          : [
              `Put the corner above its home. ${u} faces your left hand.`,
              `Dreh die Ecke über ihren Platz. ${u} zeigt zur linken Hand.`,
            ],
        rightHand
          ? [
              'Right side up, top to the left, right side back down.',
              'Rechts hoch, oben nach links, rechts wieder runter.',
            ]
          : [
              'Left side up, top to the right, left side back down.',
              'Links hoch, oben nach rechts, links wieder runter.',
            ],
      )
    }
    case 'burger_triple':
    case 'tip_corner': {
      const triple = id === 'burger_triple'
      return info(
        triple
          ? ['Fit a corner with three triggers', 'Ecke mit drei Burgern einsetzen']
          : ['Fit the same corner in fewer turns', 'Ecke mit weniger Zügen einsetzen'],
        triple
          ? [
              `One trigger would leave this corner twisted. Three put it in place with the colors facing the right way.`,
              `Ein Burger lässt die Ecke verdreht. Mit drei Burgern sitzt sie richtig, ganz ohne neuen Trick.`,
            ]
          : [
              'Tip the corner so you can use the Left Trigger. That takes fewer turns than repeating the Right Trigger.',
              'Nach dem Kippen passt ein Burger links. Das geht schneller als drei Burger.',
            ],
        [
          `The corner sits above its home, but ${top} points up instead of sideways.`,
          `Die Ecke sitzt über ihrem Platz, aber ${u} zeigt nach oben statt zur Seite.`,
        ],
        triple
          ? [
              'Do the Right Trigger three times. Slide the top back to the right between repeats.',
              'Mach drei Burger rechts. Schieb dazwischen die obere Reihe nach rechts zurück.',
            ]
          : [
              'Left side up, top halfway around, left side down. Slide the top left, then do the Left Trigger.',
              'Links hoch, oben halb herum, links runter. Oben nach links, dann ein Burger links.',
            ],
      )
    }
    case 'free_corner':
      return info(
        ['Lift a stuck corner out of its slot', 'Ecke für einen Burger befreien'],
        [
          'This corner can’t turn around in its slot. Bring it upstairs so you can put it back the right way.',
          'In ihrem Platz kann sich die Ecke nicht drehen. Hol sie hoch, dann kannst du sie richtig einsetzen.',
        ],
        [
          `A ${top} corner is in the bottom layer, but its three colors don’t all match.`,
          `Eine Ecke mit ${u} steckt unten, aber nicht alle drei Farben passen.`,
        ],
        [
          `Hold it at the front left. Put a corner without ${top} above it and do the Left Trigger.`,
          `Halte sie vorne links. Dreh eine Ecke ohne ${u} darüber und mach einen Burger links.`,
        ],
      )
    case 'car_left':
    case 'car_right':
    case 'free_middle': {
      const free = id === 'free_middle'
      const rightSide = id === 'car_right'
      return info(
        free
          ? ['Free a misplaced middle edge', 'Falsche Kante aus der Mitte holen']
          : ['Fill a gap in the middle row', 'Eine Lücke in der Mitte füllen'],
        free
          ? [
              'Park another edge here to push the stuck one out. Now you can line it up again.',
              'Parke hier eine andere Kante. So kommt die falsche heraus und du kannst sie neu ausrichten.',
            ]
          : [
              'This edge belongs between the two matching centers. The insert puts it there and repairs the first layer.',
              'Diese Kante gehört zwischen die zwei passenden Mitten. Das Auto parkt sie dort und bringt die erste Ebene wieder in Ordnung.',
            ],
        free
          ? [
              'A middle edge is flipped or between the wrong centers. Put it at the front left.',
              'Eine Kante in der Mitte sitzt verkehrt oder am falschen Platz. Halte sie vorne links.',
            ]
          : [
              `Find a top edge without ${last}. Match the front color. The top color belongs on the ${rightSide ? 'right' : 'left'}.`,
              `Such oben eine Kante ohne ${d}. Richte die Vorderfarbe aus. Die obere Farbe gehört nach ${rightSide ? 'rechts' : 'links'}.`,
            ],
        [
          free
            ? `Start with a ${last} edge above the front center. Use the left insert to park it in the gap.`
            : 'Slide the top away from the gap. Lift that side, slide back, lower it. Now slide toward the gap and tuck the corner back in with the front.',
          free
            ? `Starte mit einer Kante mit ${d} über der vorderen Mitte. Fahr sie wie ein Auto nach links hinein.`
            : 'Oben weg vom Ziel. Ziel hoch, zurück zum Ziel, Ziel runter. Schieb weiter zum Ziel und setz die Ecke mit der Vorderseite wieder ein.',
        ],
      )
    }
    case 'bar':
    case 'bar_inverse': {
      const bar = id === 'bar'
      return info(
        finishes
          ? [`Finish the ${last} cross`, `Kreuz in ${d} fertig machen`]
          : ['Start the cross with two arms', 'Die ersten zwei Arme bauen'],
        [
          'Two more edges will face up. The two finished layers stay together.',
          'Zwei weitere Kanten zeigen danach nach oben. Die beiden fertigen Ebenen bleiben erhalten.',
        ],
        bar
          ? [
              `Ignore the corners. Look for a ${last} dot or a line from left to right.`,
              `Schau nur auf die Kanten. Such in ${d} einen Punkt oder einen Balken quer.`,
            ]
          : [
              `Ignore the corners. Look for a ${last} dot or an L pointing left and back.`,
              `Schau nur auf die Kanten. Such in ${d} einen Punkt oder ein L nach links und hinten.`,
            ],
        bar
          ? [
              'Open the front, do the Right Trigger, slide the top right and close the front.',
              'Vorne öffnen, Burger rechts, oben nach rechts, vorne schließen.',
            ]
          : [
              'Open the front. Top left, right side up, top right, right side down. Close the front.',
              'Vorne öffnen. Oben nach links, rechts hoch, oben nach rechts, rechts runter. Vorne schließen.',
            ],
      )
    }
    case 'fish':
    case 'fish_mirror': {
      const rightFish = id === 'fish'
      return info(
        finishes
          ? [`Finish the ${last} face`, `Fläche in ${d} fertig machen`]
          : ['Make a fish to finish the face next', 'Einen Fisch vorbereiten'],
        [
          `The cross is ready. Turning the corners ${last} side up fills the face without breaking the cross.`,
          `Das Kreuz steht schon. Wenn die Ecken mit ${d} nach oben zeigen, ist die Fläche voll. Das Kreuz bleibt erhalten.`,
        ],
        [
          `Look for a cross with one ${last} corner. Hold that corner at the front ${rightFish ? 'left' : 'right'}. The ${last} eye faces you on the ${rightFish ? 'right' : 'left'}. No fish yet? Make one first.`,
          `Kreuz plus eine Ecke in ${d} ergibt einen Fisch. Halte die Ecke vorne ${rightFish ? 'links' : 'rechts'}. Das Auge in ${d} schaut dich ${rightFish ? 'rechts' : 'links'} an. Noch kein Fisch? Bau erst einen.`,
        ],
        rightFish
          ? [
              'Right Trigger, top left, right side up, top halfway around, right side down.',
              'Burger rechts, oben nach links, rechts hoch, oben halb herum, rechts runter.',
            ]
          : [
              'Left Trigger, top right, left side up, top halfway around, left side down.',
              'Burger links, oben nach rechts, links hoch, oben halb herum, links runter.',
            ],
      )
    }
    case 'align':
      return info(
        ['Match all four edges in one turn', 'Alle vier Kanten mit einem Zug ausrichten'],
        [
          'The edges already go around in the right order. No swapping needed!',
          'Die Kanten sind schon in der richtigen Reihenfolge. Du musst nichts tauschen!',
        ],
        [
          'All four side colors need the same turn to reach their centers.',
          'Alle vier Seitenfarben brauchen dieselbe Drehung bis zu ihrer Mitte.',
        ],
        ['Turn only the top until all four match.', 'Dreh nur die obere Reihe, bis alle vier passen.'],
      )
    case 'lrrl':
    case 'edge_swap': {
      const swap = id === 'edge_swap'
      return info(
        finishes
          ? ['Match all four side colors', 'Alle vier Seitenfarben ausrichten']
          : ['Get the edges ready to line up', 'Kanten zum Ausrichten vorbereiten'],
        swap
          ? [
              'Swap two neighbors in fewer turns than our Ub perm. The cross stays, but some corners will twist.',
              'Tausche zwei Nachbarn mit weniger Zügen als bei unserem Ub-Perm. Das Kreuz bleibt, aber ein paar Ecken verdrehen sich.',
            ]
          : [
              'Move three edges around the cross without twisting any corners. The front edge stays put.',
              'Drei Kanten wandern ums Kreuz, ohne die Ecken zu verdrehen. Die vordere Kante bleibt stehen.',
            ],
        swap
          ? [
              'Look for neighboring edges that are in the wrong order. Hold them at the front and left.',
              'Such zwei Nachbarkanten in der falschen Reihenfolge. Halte sie vorne und links.',
            ]
          : [
              'Look just above the side centers. If only one edge matches, keep it in front. The right edge will move to the left.',
              'Schau direkt über die Mitten. Passt nur eine Kante, halte sie vorne. Die rechte wandert nach links.',
            ],
        swap
          ? [
              'Do Sune, then slide the top left once more (U).',
              'Mach Sune (Fisch) und schieb die obere Reihe noch einmal nach links (U).',
            ]
          : [
              'Right side down before each top slide: left, right, right, left. Right Trigger, then right side down.',
              'Vor jedem Schieben rechts runter: links, rechts, rechts, links. Burger rechts, dann rechts runter.',
            ],
      )
    }
    case 'telephone':
    case 'corner_cycle':
    case 'corner_cycle_inverse': {
      const phone = id === 'telephone'
      return info(
        finishes
          ? ['Put all corners in their homes', 'Alle Ecken an ihren Platz bringen']
          : ['Get the corners ready to go home', 'Ecken zum Einsetzen vorbereiten'],
        phone
          ? [
              'Three corners change places. An Ab perm keeps a finished face all one color.',
              'Drei Ecken tauschen Plätze. Beim Ab-Perm bleibt eine fertige Fläche einfarbig.',
            ]
          : [
              'Move three corners between the right centers. They can still be twisted. The edges stay solved.',
              'Drei Ecken wandern zu den passenden Mitten. Sie dürfen noch verdreht sein. Die Kanten bleiben richtig.',
            ],
        phone
          ? [
              `Face ${last} toward you. If one corner is home, keep it at the top left.`,
              `Halte ${d} nach vorne. Passt eine Ecke, halte sie oben links.`,
            ]
          : [
              `Check the three colors, not the twist. If one corner matches, hold it at the front right. The front left corner goes to the back ${id === 'corner_cycle' ? 'right' : 'left'}.`,
              `Prüfe die drei Farben, egal wie die Ecke gedreht ist. Passt eine Ecke, halte sie vorne rechts. Die Ecke vorne links wandert nach hinten ${id === 'corner_cycle' ? 'rechts' : 'links'}.`,
            ],
        phone
          ? [
              'Send the 3 away three times. Turn the I into an L, tip it into a square, then bring the L and I back.',
              'Die 3 geht dreimal weg. Aus I wird L. Kipp das L zum Quadrat, dann kommen L und I zurück.',
            ]
          : id === 'corner_cycle'
            ? [
                'Slide left, raise right. Slide right, raise left. Repeat the slides, lowering each side instead.',
                'Oben nach links, rechts hoch. Oben nach rechts, links hoch. Wiederhole das Schieben und dreh die Seiten dabei runter.',
              ]
            : [
                'Raise left, slide left. Raise right, slide right. Repeat with each side going down instead.',
                'Links hoch, oben nach links. Rechts hoch, oben nach rechts. Wiederhole das mit den Seiten nach unten.',
              ],
      )
    }
    case 'twists':
      return info(
        ['Finish the last twisted corners', 'Die letzten Ecken fertig drehen'],
        [
          'Every piece is home. Only the corners need turning. Finish the whole routine to restore the other layers.',
          'Jeder Stein ist am Platz. Nur die Ecken sind verdreht. Erst am Ende sind die anderen Ebenen wieder richtig.',
        ],
        [
          `The corners match their three centers, but ${last} still faces sideways. Work at the front right.`,
          `Die Ecken passen zu ihren drei Mitten, aber ${d} zeigt noch zur Seite. Arbeite vorne rechts.`,
        ],
        [
          `Do all four turns two or four times until ${last} points up. Turn ONLY the top to the next corner. Line up the top at the end.`,
          `Mach alle vier Züge zwei- oder viermal, bis ${d} oben ist. Dreh NUR oben zur nächsten Ecke. Richte am Ende die obere Reihe aus.`,
        ],
      )
    case 'undo':
      return info(
        ['Go back to your last choice', 'Zur letzten Wahl zurück'],
        ['Try another trick from the same spot.', 'Probiere vom gleichen Stand aus einen anderen Trick.'],
        [
          'Use this right after the trick you want to undo.',
          'Direkt nach dem Trick, den du zurücknehmen willst.',
        ],
        [
          'Reverse the turn order and turn each face the other way.',
          'Kehre die Reihenfolge um und dreh jede Seite andersherum.',
        ],
      )
    default:
      throw Error(`Unknown trick: ${id}`)
  }
}

export function trickBeat(trick: Trick, step: number): string {
  const setup = trick.setup ? trick.setup.split(' ').length : 0
  if (step <= setup) {
    if (trick.id === 'make_room') return t('Setup: bring the spot over', 'Vorbereitung: Platz herholen')
    if (trick.id === 'crane') return t('Setup: bottom right', 'Vorbereitung: unten rechts')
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
