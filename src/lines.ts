// Spoken copy is deliberately shorter than the text on screen. Keep this
// module browser-independent: the local recording script imports it in Node.
type Line = readonly [english: string, german: string]
export const names = [
  ['White', 'Weiß'],
  ['Red', 'Rot'],
  ['Green', 'Grün'],
  ['Yellow', 'Gelb'],
  ['Orange', 'Orange'],
  ['Blue', 'Blau'],
  ['Pink', 'Pink'],
  ['Purple', 'Lila'],
  ['Turquoise', 'Türkis'],
  ['Lime', 'Hellgrün'],
] as const

// Whole phrases, not isolated words spliced into the middle of sentences.
type ColorCue = `${'top' | 'front' | 'center'}:${(typeof names)[number][0]}`
const colors = {} as Record<ColorCue, Line>
for (const [en, de] of names) {
  const color = en === 'Lime' ? 'lime green' : en.toLowerCase()
  const adjective = de === 'Orange' ? 'orangefarbene' : de === 'Lila' ? 'lila' : de.toLowerCase() + 'e'
  colors[`top:${en}`] = [`Keep ${color} on top.`, `Halte ${de} nach oben.`]
  colors[`front:${en}`] = [`The ${color} center faces you.`, `Die ${adjective} Mitte zeigt zu dir.`]
  colors[`center:${en}`] = [`Find the ${color} center.`, `Wo ist die ${adjective} Mitte?`]
}

export const lines = {
  home: [
    'Let’s solve your cube! Scan it, or pick the colors yourself.',
    'Lass uns deinen Würfel lösen! Zeig ihn mir mit der Kamera oder wähle die Farben selbst aus.',
  ],
  demo: [
    'Watch the cube on screen. We’ll solve it together, one turn at a time.',
    'Schau auf den Würfel am Bildschirm. Wir lösen ihn gemeinsam, Zug für Zug.',
  ],
  chooseDrill: [
    'Pick a challenge. We’ll mix up your cube together. Then you try to solve it!',
    'Such dir eine Aufgabe aus. Wir mischen deinen Würfel zusammen. Dann versuchst du, ihn zu lösen!',
  ],
  prepare: [
    'Start with a solved cube. Copy my turns to mix it up.',
    'Nimm einen gelösten Würfel. Mach meine Drehungen nach, um ihn zu mischen.',
  ],
  ready: [
    'Now it’s your turn! Can you get one color on each side again?',
    'Jetzt bist du dran! Schaffst du es, dass jede Seite wieder nur eine Farbe hat?',
  ],
  mixReady: ['Your cube is ready for the challenge!', 'Dein Würfel ist bereit für die Aufgabe!'],
  mixScan: [
    'I can show you how to get to the starting position from here.',
    'Ich zeige dir, wie du von hier zur Startposition kommst.',
  ],
  keepTrying: [
    'Not quite yet. Try another turn, or ask me to show you.',
    'Fast geschafft! Versuch noch einen Zug oder lass es dir zeigen.',
  ],
  hintOne: [
    'Look at the stripe on the right. Where does it belong?',
    'Schau auf den Streifen rechts. Wo gehört er hin?',
  ],
  hintTwo: [
    'Start with the top row. Match it to the center in front.',
    'Fang mit der oberen Reihe an. Pass sie an die Mitte vorne an.',
  ],
  hintCorner: [
    'Find the missing top corner down below. Open a space on the right, slide the corner in, then close it.',
    'Such unten die fehlende Ecke von oben. Mach rechts Platz, schieb die Ecke hinein und mach wieder zu.',
  ],
  hintLoop: [
    'Try the top, then the right side. Now turn each one back in the same order.',
    'Versuch es oben, dann rechts. Dreh beide in der gleichen Reihenfolge wieder zurück.',
  ],
  hintFive: [
    'Look at the front. How can you bring the cross back to the top?',
    'Schau nach vorne. Wie bekommst du das Kreuz wieder nach oben?',
  ],
  hintMix: [
    'Start with a half turn of the bottom. Then look at the back.',
    'Dreh zuerst die untere Reihe zweimal. Schau dann auf die Rückseite.',
  ],
  hold: ['Look at the centers.', 'Schau auf die Mitten.'],
  result: [
    'After the turn, your cube should look like this.',
    'So soll dein Würfel nach der Drehung aussehen.',
  ],
  done: ['You did it! All six sides match!', 'Du hast es geschafft! Alle sechs Seiten stimmen!'],
  fast: ['Let’s take a shortcut!', 'Wir nehmen eine Abkürzung!'],
  patternDone: ['You did it! Look at your pattern!', 'Geschafft! Schau dir dein Muster an!'],
  solved: [
    'Start with a solved cube, or scan yours first.',
    'Starte mit einem gelösten Würfel oder nutze die Kamera.',
  ],
  scanned: ['Pick a new pattern for your cube!', 'Wähle ein neues Muster für deinen Würfel!'],
  pattern: [
    'Pick the pattern on your cube to solve it.',
    'Wähle das Muster auf deinem Würfel, um ihn zu lösen.',
  ],
  stripes: ['Let’s make stripes!', 'Wir machen Streifen!'],
  checkerboard: ['Let’s make a checkerboard!', 'Wir machen ein Schachbrett!'],
  spots: ['Let’s make six spots!', 'Wir machen sechs Punkte!'],
  cube: ['Let’s make a cube inside a cube!', 'Wir machen einen Würfel im Würfel!'],
  crosses: ['Let’s make crosses!', 'Wir machen Kreuze!'],
  superflip: ['Let’s do the super flip!', 'Wir machen den Superflip!'],

  U: ['Slide the top to the left.', 'Dreh die obere Reihe nach links.'],
  "U'": ['Slide the top to the right.', 'Dreh die obere Reihe nach rechts.'],
  U2: ['Slide the top to the left, twice.', 'Dreh die obere Reihe zweimal nach links.'],
  D: ['Slide the bottom to the right.', 'Dreh die untere Reihe nach rechts.'],
  "D'": ['Slide the bottom to the left.', 'Dreh die untere Reihe nach links.'],
  D2: ['Slide the bottom to the right, twice.', 'Dreh die untere Reihe zweimal nach rechts.'],
  R: ['Turn the right side up.', 'Dreh die rechte Seite nach oben.'],
  "R'": ['Turn the right side down.', 'Dreh die rechte Seite nach unten.'],
  R2: ['Turn the right side up, twice.', 'Dreh die rechte Seite zweimal nach oben.'],
  L: ['Turn the left side down.', 'Dreh die linke Seite nach unten.'],
  "L'": ['Turn the left side up.', 'Dreh die linke Seite nach oben.'],
  L2: ['Turn the left side down, twice.', 'Dreh die linke Seite zweimal nach unten.'],
  F: ['Turn the front face clockwise.', 'Dreh die Vorderseite im Uhrzeigersinn.'],
  "F'": ['Turn the front face counterclockwise.', 'Dreh die Vorderseite gegen den Uhrzeigersinn.'],
  F2: ['Turn the front face clockwise, twice.', 'Dreh die Vorderseite zweimal im Uhrzeigersinn.'],
  B: ['Move the top of the back face to the left.', 'Dreh die hintere Seite oben nach links.'],
  "B'": ['Move the top of the back face to the right.', 'Dreh die hintere Seite oben nach rechts.'],
  B2: [
    'Move the top of the back face to the left, twice.',
    'Dreh die hintere Seite oben zweimal nach links.',
  ],

  stage0: ['Let’s make a cross on top.', 'Wir machen oben ein Kreuz.'],
  stage1: ['Now for the top corners.', 'Jetzt kommen die oberen Ecken dran.'],
  stage2: ['Let’s do the middle row.', 'Jetzt kommt die mittlere Reihe dran.'],
  stage3: ['Let’s make a cross underneath.', 'Unten entsteht jetzt auch ein Kreuz.'],
  stage4: ['Let’s line up the edges.', 'Jetzt ordnen wir die Kanten.'],
  stage5: ['Let’s move the last corners into place.', 'Jetzt ordnen wir die letzten Ecken.'],
  stage6: ['Just a few more twists!', 'Jetzt drehen wir noch die letzten Ecken!'],
  milestone0: [
    'Great work! See the cross on top? Each arm matches a center on the side.',
    'Gut gemacht! Siehst du das Kreuz oben? Jeder Arm passt zu einer Mitte an der Seite.',
  ],
  milestone1: [
    'Well done! The whole top is one color, and the first row matches on every side.',
    'Super! Oben haben alle Felder die gleiche Farbe. Auch die erste Reihe stimmt auf allen Seiten!',
  ],
  milestone2: [
    'Two whole rows are done! Now for the last one.',
    'Zwei ganze Reihen sind fertig! Jetzt kommt die letzte.',
  ],
  milestone3: [
    'Take a peek underneath. There’s a cross, just like on top!',
    'Schau mal unten nach. Da ist ein Kreuz, genau wie oben!',
  ],
  milestone4: [
    'Look down the middle of each side. All three colors match!',
    'Schau auf den mittleren Streifen jeder Seite. Alle drei Felder haben dieselbe Farbe!',
  ],
  milestone5: [
    'Every corner is in the right spot! Now we just need to turn them the right way.',
    'Jede Ecke ist am richtigen Platz! Jetzt drehen wir sie noch richtig herum.',
  ],

  edgeHome: [
    'This turn puts the edge in its home. See how both colors line up with their centers?',
    'Jetzt kommt die Kante an ihren Platz. Siehst du, wie beide Farben zu ihren Mitten passen?',
  ],
  cornerHome: [
    'This brings the corner home. All three colors will match their sides!',
    'Jetzt sitzt die Ecke richtig. Alle drei Farben passen dann zu ihren Seiten!',
  ],
  stays: [
    'Our piece stays put. Now we put the other pieces back.',
    'Unser Stein bleibt stehen. Jetzt bringen wir die anderen Steine zurück.',
  ],
  slide: [
    'We slide this piece along the bottom. That keeps the pieces on top safe.',
    'Wir schieben den Stein unten an die richtige Stelle. So bleiben die Steine oben an ihrem Platz.',
  ],
  twisted: [
    'Now the right color points down. We can leave this corner alone!',
    'Jetzt zeigt die richtige Farbe nach unten. Diese Ecke ist fertig!',
  ],
  white_edge: [
    'A piece with two colors is an edge. Both colors need to match their centers.',
    'Ein Stein mit zwei Farben heißt Kante. Beide Farben sollen zu ihren Mitten passen.',
  ],
  white_corner: [
    'A corner has three colors. It belongs between the three centers of those colors. We’ll make space, slide it in, and close it again.',
    'Eine Ecke hat drei Farben. Sie gehört zwischen die drei passenden Mitten. Wir machen Platz, schieben die Ecke hinein und schließen die Lücke wieder.',
  ],
  free_corner: [
    'This corner is stuck the wrong way. Let’s bring it down so it can go back up the right way.',
    'Diese Ecke steckt falsch drin. Wir holen sie nach unten, damit sie richtig nach oben kann.',
  ],
  middle_edge: [
    'This edge belongs in the middle row. Let’s tuck it between its two matching centers.',
    'Diese Kante gehört in die mittlere Reihe. Wir schieben sie zwischen die zwei passenden Mitten.',
  ],
  free_middle: [
    'This edge is in the wrong spot. Let’s push it out so we can put it back the right way.',
    'Diese Kante sitzt falsch. Wir schieben sie heraus und setzen sie dann richtig ein.',
  ],
  yellow_cross: [
    'Look underneath. We want four edges around the center to make a cross. This trick flips the edges.',
    'Schau mal unten nach. Wir möchten vier Kanten um die Mitte legen. Dieser Trick kippt die Kanten für das Kreuz.',
  ],
  yellow_edges: [
    'The cross is ready. Now we move the edges so their other colors match the sides.',
    'Das Kreuz ist fertig. Wir verschieben die Kanten, damit ihre anderen Farben zu den Seiten passen.',
  ],
  yellow_positions: [
    'Let’s move the corners between their matching centers. It’s okay if they still point sideways.',
    'Wir schieben die Ecken zwischen die passenden Mitten. Sie dürfen noch zur Seite zeigen.',
  ],
  yellow_twist: [
    'We twist one corner at a time. Some pieces will look mixed up. Keep going and they’ll come back!',
    'Wir drehen eine Ecke nach der anderen. Ein paar Steine geraten durcheinander. Mach weiter, sie kommen zurück!',
  ],
  finish: [
    'Just line up the bottom row with the sides!',
    'Jetzt muss die unterste Reihe noch zu den Seiten passen!',
  ],

  scan: [
    'Turn the whole cube slowly. Start on any side. I’ll take the pictures.',
    'Dreh den ganzen Würfel langsam. Fang an, wo du magst. Ich mache die Fotos.',
  ],
  keepTurning: [
    'Keep turning slowly. You can show two sides at once!',
    'Dreh langsam weiter. Du kannst zwei Seiten auf einmal zeigen!',
  ],
  oneLeft: ['One side left!', 'Noch eine Seite!'],
  twoLeft: ['Two sides left!', 'Noch zwei Seiten!'],
  newColor: ['Show me a new color in the middle.', 'Ich suche eine neue Farbe in der Mitte.'],
  retake: [
    'Show me that side again. Either way up works!',
    'Zeig mir diese Seite noch mal. Egal, was oben ist!',
  ],
  tilt: [
    'Tilt the cube so I can see the side next to it, too.',
    'Kipp den Würfel, damit ich auch die Seite daneben sehe.',
  ],
  retry: [
    'Show me the marked sides again. You can also tap one to retake it.',
    'Dreh den Würfel noch mal langsam zu den markierten Seiten. Du kannst sie auch antippen.',
  ],
  paint: [
    'Pick a color, then tap a square. The center stays put.',
    'Wähle eine Farbe und tippe auf ein Feld. Die Mitte bleibt fest.',
  ],
  review: [
    'Is this your cube? Tap a side to fix its colors.',
    'Ist das dein Würfel? Tippe auf eine Seite, um Farben zu ändern.',
  ],
  unsure: [
    'Let’s check the pictures. Are the colors right? Is the right side up?',
    'Prüfen wir die Bilder. Stimmen die Farben? Sind alle Seiten richtig herum?',
  ],
  rotated: [
    'That picture looks turned. Try rotating it.',
    'Das Bild sieht verdreht aus. Versuch es zu drehen.',
  ],
  counts: [
    'We need nine squares of each color. Tap a side to fix it.',
    'Wir brauchen jede Farbe neunmal. Tippe auf eine Seite zum Ändern.',
  ],
  invalid: [
    'These pieces don’t fit together yet. Check the colors and which edge was on top.',
    'Diese Steine passen noch nicht zusammen. Prüfe die Farben und welche Kante oben war.',
  ],
  replan: [
    'Your cube looks different. If the colors are right, let’s make a new plan.',
    'Dein Würfel sieht anders aus. Wenn die Farben stimmen, machen wir einen neuen Plan.',
  ],
  matched: [
    'That matches! Your cube is ready for the turn on screen.',
    'Das passt! Jetzt kannst du die gezeigte Drehung machen.',
  ],
  advanced: ['You did that turn! Let’s keep going.', 'Die Drehung stimmt! Weiter geht’s!'],
  jumped: [
    'I found your step! Let’s keep going from here.',
    'Ich habe deinen Schritt gefunden! Von hier aus geht’s weiter.',
  ],
  ...colors,
} satisfies Record<string, Line>

export type Cue = keyof typeof lines
export type Move = `${'U' | 'R' | 'F' | 'D' | 'L' | 'B'}${'' | "'" | '2'}`
export const stages: Cue[] = ['stage0', 'stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6']
export const milestones: Cue[] = [
  'milestone0',
  'milestone1',
  'milestone2',
  'milestone3',
  'milestone4',
  'milestone5',
]
