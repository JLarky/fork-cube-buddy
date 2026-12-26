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
  colors[`top:${en}`] = [`Keep ${color} on top.`, `Halte ${de} nach oben.`]
  colors[`front:${en}`] = [`The ${color} center faces you.`, `Die Seite mit ${de} in der Mitte zeigt zu dir.`]
  colors[`center:${en}`] = [`Find the ${color} center.`, `Welche Seite hat ${de} in der Mitte?`]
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
    'Find the missing corner below. Turn the right side down, slide the corner in and turn the right side back up.',
    'Such unten die fehlende Ecke. Dreh die rechte Seite nach unten, schieb die Ecke hinein und dreh die rechte Seite wieder hoch.',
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
  hold: ['Look at the centers.', 'Schau auf die Mittelsteine.'],
  holdAny: [
    'Hold your cube any way you like, and turn the picture to match.',
    'Halte deinen Würfel, wie du magst, und dreh das Bild passend dazu.',
  ],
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
  plusMinus: ['Let’s make a plus and a minus!', 'Wir machen ein Plus und ein Minus!'],
  spots: ['Let’s make six spots!', 'Wir machen sechs Punkte!'],
  hi: ['Let’s spell hi all around the cube!', 'Wir schreiben Hi rund um den Würfel!'],
  tetris: ['Let’s make Tetris blocks!', 'Wir machen Tetrissteine!'],
  anaconda: ['Let’s make an anaconda!', 'Wir machen eine Anakonda!'],
  cube: ['Let’s make a cube inside a cube!', 'Wir machen einen Würfel im Würfel!'],
  crosses: ['Let’s make crosses!', 'Wir machen Kreuze!'],
  tripleCube: ['Let’s make a triple cube!', 'Wir machen einen Dreifachwürfel!'],
  giftBox: ['Let’s wrap a gift box!', 'Wir packen ein Geschenk ein!'],
  superflip: ['Let’s do the super flip!', 'Wir machen den Superflip!'],
  twist: ['Let’s twist two corners. Your cube will look broken!', 'Wir verdrehen zwei Ecken. Dein Würfel sieht dann kaputt aus!'],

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

  // In coach mode an introduction explains the choice, then short cues
  // describe the job of each turn. The actual direction is always spoken too.
  coachCross: [
    'Find an edge with the top color. Which side matches its other color?',
    'Such eine Kante mit der Farbe von oben. Zu welcher Seite passt die andere Farbe?',
  ],
  coachCorner: [
    'Find the three centers that match this corner. Slide it underneath its spot.',
    'Such die drei Mittelsteine, die zu dieser Ecke passen. Schieb die Ecke genau darunter.',
  ],
  coachTip: [
    'The top color points down. First we need to tip the corner onto its side.',
    'Die Farbe von oben zeigt nach unten. Zuerst kippen wir die Ecke zur Seite.',
  ],
  coachMiddle: [
    'Find an edge without the top or bottom color. It belongs between its two matching centers.',
    'Such eine Kante ohne die Farben von oben und unten. Sie gehört zwischen die beiden passenden Mittelsteine.',
  ],
  coachDot: [
    'Look underneath. Just a dot? Flip two edges to start the cross.',
    'Schau unten nach. Nur ein Punkt? Für das Kreuz drehen wir zwei Kanten um.',
  ],
  coachBar: [
    'See the line underneath? Flip two edges to finish the cross.',
    'Siehst du den Strich unten? Für das Kreuz drehen wir zwei Kanten um.',
  ],
  coachElbow: [
    'See the little L underneath? Flip two edges to finish the cross.',
    'Siehst du unten das kleine L? Für das Kreuz drehen wir zwei Kanten um.',
  ],
  coachSwap: [
    'Look at the sides of the cross. Which two edges need to trade places?',
    'Schau auf die Seiten vom Kreuz. Welche beiden Kanten müssen den Platz tauschen?',
  ],
  coachCorners: [
    'Which corner can stay? The other three trade places. Ignore twists for now.',
    'Welche Ecke darf bleiben? Drei Ecken wechseln den Platz. Wie sie gedreht sind, ist noch egal.',
  ],
  coachTwist: [
    'Twist the corner at the bottom left in front. Count four turns at a time.',
    'Wir drehen die Ecke vorne links unten. Zähl immer bis vier.',
  ],
  coachAim: ['Line up both colors with their centers.', 'Beide Farben sollen zu den Mittelsteinen passen.'],
  coachLift: ['Bring the edge up beside its center.', 'Hol die Kante nach oben neben ihre Mitte.'],
  coachMakeRoom: [
    'Make room without losing the other arms of the cross.',
    'Mach Platz für die Kante. Die anderen Arme brauchen wir noch.',
  ],
  coachRestore: ['Bring the other arms of the cross back.', 'Hol die anderen Arme vom Kreuz zurück.'],
  coachUnder: ['Move the corner right under its spot.', 'Schieb die Ecke direkt unter ihren Platz.'],
  coachChooseSide: [
    'Which side of the corner shows the top color? Turn that side first.',
    'Wo siehst du an der Ecke die Farbe von oben? Dreh diese Seite zuerst.',
  ],
  coachMakeSpace: ['Turn this side to make room.', 'Dreh diese Seite, um Platz zu machen.'],
  coachSlide: ['Slide the corner into the gap.', 'Schieb die Ecke in die Lücke.'],
  coachCornerUp: [
    'Turn the side back. That brings the corner up.',
    'Dreh die Seite zurück. So kommt die Ecke nach oben.',
  ],
  coachOut: ['Slide the corner out of the way.', 'Schieb die Ecke aus dem Weg.'],
  coachRestoreCross: [
    'Turn the side back to restore the cross.',
    'Dreh die Seite zurück, damit das Kreuz wieder stimmt.',
  ],
  coachAside: ['Slide the edge out of the way first.', 'Schieb die Kante zuerst zur Seite.'],
  coachMiddleSlide: ['Bring the edge and corner together.', 'Bring die Kante und die Ecke zusammen.'],
  coachPair: ['Keep the two pieces together.', 'Lass die beiden Steine zusammen.'],
  coachOtherSide: ['Now turn the other side.', 'Dreh jetzt die andere Seite.'],
  coachTuck: ['Slide the pair into the gap.', 'Schieb das Paar in die Lücke.'],
  coachRestoreRow: [
    'Turn the side back to fix the top row.',
    'Dreh die Seite zurück, damit die obere Reihe wieder stimmt.',
  ],
  coachStartFlip: ['Turn this side to move two edges.', 'Dreh diese Seite, um zwei Kanten zu bewegen.'],
  coachEndFlip: [
    'Turn the first side back. Look underneath again!',
    'Dreh die erste Seite zurück. Schau noch mal unten nach!',
  ],
  coachFirst: ['Turn the first side.', 'Dreh die erste Seite.'],
  coachSecond: ['Turn the second side.', 'Dreh die zweite Seite.'],
  coachUndoFirst: ['Turn the first side back.', 'Dreh die erste Seite zurück.'],
  coachUndoSecond: ['Turn the second side back.', 'Dreh die zweite Seite zurück.'],
  coachAlign: ['Match the side colors to the centers.', 'Pass die Farben an die Mittelsteine an.'],
  coachSetSwap: [
    'Bring the edges to the swapping spot.',
    'Hol die Kanten zum Tauschen an die richtige Stelle.',
  ],
  coachBottom: [
    'Turn the bottom row to move the next piece into place.',
    'Dreh die untere Reihe, um den nächsten Stein zu verschieben.',
  ],
  coachDouble: ['This time, go halfway around.', 'Diesmal geht es eine halbe Runde weiter.'],
  coachReturn: ['Turn that side back again.', 'Dreh diese Seite wieder zurück.'],
  coachReturnRow: ['Slide the bottom back.', 'Dreh die untere Reihe zurück.'],
  coachNext: [
    'Move only the bottom to bring the next corner to the front left.',
    'Dreh nur die untere Reihe, um die nächste Ecke nach vorne links zu holen.',
  ],
  coachLoop: [
    'Same four turns again. Keep holding the cube the same way.',
    'Noch mal die vier Züge. Halte den Würfel genau wie vorher.',
  ],
  coachGoal: ['Here’s our goal. Just look for now.', 'Das ist unser Ziel. Jetzt nur schauen.'],

  edgeHome: [
    'This turn puts the edge in place. See how both colors line up with their centers?',
    'Jetzt kommt die Kante an ihren Platz. Siehst du, wie beide Farben zu den Mittelsteinen passen?',
  ],
  cornerHome: [
    'This brings the corner into place. All three colors will match their sides!',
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
    'Ein Stein mit zwei Farben heißt Kante. Beide Farben sollen zu den Mittelsteinen passen.',
  ],
  white_corner: [
    'A corner has three colors. It belongs between the three matching centers. Slide it into place and turn the side back.',
    'Eine Ecke hat drei Farben. Sie gehört zwischen die drei passenden Mittelsteine. Schieb die Ecke an ihren Platz und dreh die Seite zurück.',
  ],
  free_corner: [
    'This corner is stuck the wrong way. Let’s bring it down so it can go back up the right way.',
    'Diese Ecke steckt falsch drin. Wir holen sie nach unten, damit sie richtig nach oben kann.',
  ],
  middle_edge: [
    'This edge belongs in the middle row. Let’s tuck it between its two matching centers.',
    'Diese Kante gehört in die mittlere Reihe. Wir schieben sie zwischen die zwei passenden Mittelsteine.',
  ],
  free_middle: [
    'This edge is in the wrong spot. Let’s push it out so we can put it back the right way.',
    'Diese Kante sitzt falsch. Wir schieben sie heraus und setzen sie dann richtig ein.',
  ],
  yellow_cross: [
    'Look underneath. We want four edges around the center to make a cross. We’ll flip two edges.',
    'Schau mal unten nach. Wir möchten vier Kanten um die Mitte legen. Dafür drehen wir zwei Kanten um.',
  ],
  yellow_edges: [
    'The cross is ready. Now we move the edges so their other colors match the sides.',
    'Das Kreuz ist fertig. Wir verschieben die Kanten, damit ihre anderen Farben zu den Seiten passen.',
  ],
  yellow_positions: [
    'Let’s move the corners between their matching centers. It’s okay if they still point sideways.',
    'Wir schieben die Ecken zwischen die passenden Mittelsteine. Sie dürfen noch zur Seite zeigen.',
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
  paint2: [
    'Hold the cube with any side toward you, and copy that side.',
    'Halte eine beliebige Seite zu dir und male sie nach.',
  ],
  paint2Turn: [
    'Turn the whole cube to the left. Copy the new side in front.',
    'Dreh den ganzen Würfel nach links. Male die neue Seite vorne nach.',
  ],
  paint2Up: [
    'Go back to the first side, then tip the top toward you.',
    'Dreh zurück zur ersten Seite und kipp die obere Seite zu dir.',
  ],
  paint2Down: [
    'Tip the cube toward you twice more, until the bottom faces you.',
    'Kipp den Würfel noch zweimal zu dir, bis die untere Seite zu dir zeigt.',
  ],
  scan2: [
    'Show me a corner, so I can see three sides at once. Then turn the cube slowly.',
    'Zeig mir eine Ecke, sodass ich drei Seiten auf einmal sehe. Dann dreh den Würfel langsam.',
  ],
  keepTurning2: [
    'Keep turning slowly, one corner at a time.',
    'Dreh langsam weiter, eine Ecke nach der anderen.',
  ],
  lost2: [
    'Go back to a corner I already saw, then turn slowly from there.',
    'Geh zurück zu einer Ecke, die ich schon kenne, und dreh von dort langsam weiter.',
  ],
  counts2: [
    'We need four squares of each color. Tap a side to fix it.',
    'Wir brauchen jede Farbe viermal. Tippe auf eine Seite zum Ändern.',
  ],
  invalid2: [
    'These corners don’t fit together yet. Check the colors and which way up each side was.',
    'Diese Ecken passen noch nicht zusammen. Prüfe die Farben und was auf jeder Seite oben war.',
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
  liveStart: [
    'Show me two sides of your cube. Wait before you turn.',
    'Zeig mir zwei Seiten deines Würfels. Warte noch mit dem Drehen.',
  ],
  liveTilt: [
    'Tilt the whole cube a little so I can see another side.',
    'Kipp den ganzen Würfel ein bisschen, damit ich noch eine Seite sehe.',
  ],
  liveHalf: [
    'Halfway there. Once more in the same direction.',
    'Die Hälfte ist geschafft. Noch einmal in dieselbe Richtung.',
  ],
  liveUndo: [
    'That looks like a different turn. Let’s turn it back.',
    'Das sieht nach einem anderen Zug aus. Dreh ihn wieder zurück.',
  ],
  liveCheck: ['Let’s check your cube.', 'Lass uns deinen Würfel prüfen.'],
  ...colors,
} satisfies Record<string, Line>

export type Cue = keyof typeof lines
export type Move = `${'U' | 'R' | 'F' | 'D' | 'L' | 'B'}${'' | "'" | '2'}`
// Two or more outer layers of a big cube together, like Rw and 3Rw.
export type Wide = `${'' | '3' | '4' | '5' | '6'}${'U' | 'R' | 'F' | 'D' | 'L' | 'B'}w${'' | "'" | '2'}`

export type LayerMove = Wide | `${'2' | '3' | '4' | '5' | '6'}${Move}`

// A wide turn says the same as the plain one, about more layers than one.
const two: Record<string, [one: Line, two: Line]> = {
  U: [['the top', 'die obere Reihe'], ['the top two rows', 'die oberen zwei Reihen']],
  D: [['the bottom', 'die untere Reihe'], ['the bottom two rows', 'die unteren zwei Reihen']],
  R: [['the right side', 'die rechte Seite'], ['the right two layers', 'die rechten zwei Ebenen']],
  L: [['the left side', 'die linke Seite'], ['the left two layers', 'die linken zwei Ebenen']],
  F: [['the front face', 'die Vorderseite'], ['the front two layers', 'die vorderen zwei Ebenen']],
  B: [['the back face', 'die hintere Seite'], ['the back two layers', 'die hinteren zwei Ebenen']],
}
const from: Record<string, Line> = {
  U: ['top', 'oben'], D: ['bottom', 'unten'], R: ['right', 'rechts'],
  L: ['left', 'links'], F: ['front', 'vorne'], B: ['back', 'hinten'],
}
export function phrase(key: Cue | LayerMove): Line {
  if (key in lines) return lines[key as Cue]
  const move = key.replace(/^\d|w/g, '') as Move
  const [one, both] = two[move[0]]
  const [en, de] = lines[move]
  if (!key.includes('w')) {
    const [side, seite] = from[move[0]]
    const row = 'UD'.includes(move[0])
    const i = Number(key[0]) - 2
    const layer = `the ${['second', 'third', 'fourth', 'fifth', 'sixth'][i]} ${row ? 'row' : 'layer'} from the ${side}`
    const ebene = `die ${['zweite', 'dritte', 'vierte', 'fünfte', 'sechste'][i]} ${row ? 'Reihe' : 'Ebene'} von ${seite}`
    return [en.replace(one[0], layer), de.replace(one[1], ebene)]
  }
  const many = ({ 3: ['three', 'drei'], 4: ['four', 'vier'], 5: ['five', 'fünf'], 6: ['six', 'sechs'] } as Record<string, Line>)[key[0]]
  const more = many ? [both[0].replace('two', many[0]), both[1].replace('zwei', many[1])] : both
  return [en.replace(one[0], more[0]), de.replace(one[1], more[1])]
}

export const stages: Cue[] = ['stage0', 'stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6']
export const milestones: Cue[] = [
  'milestone0',
  'milestone1',
  'milestone2',
  'milestone3',
  'milestone4',
  'milestone5',
]
