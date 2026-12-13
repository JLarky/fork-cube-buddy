import { pieceLocation } from './cube'
import { side } from './engine'
import { lines, type Cue } from './lines'
import { t } from './ui'

const tricks = {
  cross: ['Edge of the cross', 'Kante fürs Kreuz'],
  setup: ['Line it up', 'Ausrichten'],
  insert: ['Insert a corner', 'Ecke einsetzen'],
  tip: ['Turn the corner', 'Ecke drehen'],
  free: ['Remove a corner', 'Ecke herausholen'],
  bridge: ['Insert an edge', 'Kante einsetzen'],
  eject: ['Remove an edge', 'Kante herausholen'],
  flip: ['Flip two edges', 'Zwei Kanten umdrehen'],
  swap: ['Swap two edges', 'Zwei Kanten tauschen'],
  cycle: ['Move three corners', 'Drei Ecken versetzen'],
  twist: ['Twist the corner', 'Ecke drehen'],
  finish: ['Align the bottom row', 'Untere Reihe ausrichten'],
} as const

export type Beat = {
  trick: keyof typeof tricks
  number: number
  length: number
  round?: string
  intro: Cue
  cue: Cue
}

// What a trick does, in plain words. Lessons lead with this and keep the
// nickname (Burger, Auto, …) as a memory aid.
export const plainName = (trick: keyof typeof tricks) => t(tricks[trick][0], tricks[trick][1])

export function trickName({ trick, round }: Beat) {
  const [en, de] = tricks[trick]
  return t(en, de) + (round ? ` · ${round}` : '')
}

// Follow the solver's lesson boundaries, not substrings of an arbitrary
// solution. The same trick can use different faces or be mirrored. Separate
// an optional bottom setup from the repeated sequence it leads into.
export function coaching(goal: string, moves: string[], piece: string, states: string[]): Beat[] {
  const beats: Beat[] = []
  function group(trick: Beat['trick'], intro: Cue, cues: Cue[], round?: string) {
    cues.forEach((cue, i) => beats.push({ trick, intro, cue, number: i + 1, length: cues.length, round }))
  }
  function setup(intro: Cue, cue: Cue) {
    if (moves[0][0] === 'D') group('setup', intro, [cue])
  }
  switch (goal) {
    case 'white_edge':
      // Cross insertions are searched, not a fixed sequence. Describe the
      // actual edge's movement instead of inventing a trigger for it.
      group(
        'cross',
        'coachCross',
        moves.map((_, i) => {
          const from = pieceLocation(states[i], piece)
          const to = pieceLocation(states[i + 1], piece)
          if (from === to && i === moves.length - 1) return 'coachRestore'
          if (from[0] !== 'U' && to[0] === 'U') return 'coachLift'
          return to === piece ? 'coachAim' : 'coachMakeRoom'
        }),
      )
      break
    case 'white_corner': {
      const tip = moves.length >= 7
      const intro = tip ? 'coachTip' : 'coachCorner'
      setup(intro, 'coachUnder')
      if (tip) {
        group('tip', intro, ['coachMakeSpace', 'coachOut', 'coachRestoreCross'])
        group('setup', intro, ['coachUnder'])
      }
      group('insert', intro, ['coachChooseSide', 'coachSlide', 'coachCornerUp'])
      break
    }
    case 'free_corner':
      group('free', 'free_corner', ['coachMakeSpace', 'coachOut', 'coachRestoreCross'])
      break
    case 'middle_edge':
    case 'free_middle': {
      const insert = goal === 'middle_edge'
      const intro = insert ? 'coachMiddle' : 'free_middle'
      setup(intro, insert ? 'coachAside' : 'coachBottom')
      group(insert ? 'bridge' : 'eject', intro, [
        'coachMakeSpace',
        'coachBottom',
        insert ? 'coachMiddleSlide' : 'coachRestoreCross',
        insert ? 'coachPair' : 'coachBottom',
        'coachOtherSide',
        insert ? 'coachTuck' : 'coachBottom',
        'coachRestoreRow',
      ])
      break
    }
    case 'yellow_cross': {
      // Read only the four edges, even when some corners also face down.
      const bottom = side(states[0], 'D')
      const arms = [1, 3, 5, 7].filter((i) => bottom[i] === 'D')
      const intro = !arms.length ? 'coachDot' : arms[0] + arms[1] === 8 ? 'coachBar' : 'coachElbow'
      group('flip', intro, [
        'coachStartFlip',
        'coachFirst',
        'coachSecond',
        'coachUndoFirst',
        'coachUndoSecond',
        'coachEndFlip',
      ])
      break
    }
    case 'yellow_edges':
      if (moves.length === 1) group('setup', 'coachAlign', ['coachAlign'])
      else {
        setup('coachSwap', 'coachSetSwap')
        group('swap', 'coachSwap', [
          'coachMakeSpace',
          'coachBottom',
          'coachReturn',
          'coachBottom',
          'coachMakeSpace',
          'coachDouble',
          'coachReturn',
          'coachAlign',
        ])
      }
      break
    case 'yellow_positions':
      group(
        'cycle',
        'coachCorners',
        moves.map((move, i) => {
          const undo = moves.slice(0, i).some((m) => m[0] === move[0])
          if (move[0] === 'D') return move.endsWith("'") ? 'coachReturnRow' : 'coachBottom'
          return undo ? 'coachReturn' : 'coachMakeSpace'
        }),
      )
      break
    case 'yellow_twist': {
      setup('coachTwist', 'coachNext')
      const rounds = (moves.length - beats.length) / 4
      for (let i = 1; i <= rounds; i++) {
        group(
          'twist',
          'coachTwist',
          ['coachFirst', 'coachSecond', 'coachUndoFirst', 'coachUndoSecond'],
          `${i}/${rounds}`,
        )
      }
      break
    }
    case 'finish':
      group('finish', 'finish', ['coachAlign'])
      break
  }
  if (beats.length !== moves.length) throw Error(`Unrecognized ${goal} sequence`)
  return beats
}

export function coachCue(beat: Beat, step: number, firstInStage: boolean): Cue {
  if (beat.trick === 'insert') return beat.cue
  if (
    step === 1 &&
    (firstInStage || ['coachTip', 'free_corner', 'free_middle'].includes(beat.intro) || beat.trick === 'flip')
  )
    return beat.intro
  if (beat.trick === 'twist' && beat.number === 1 && step > 2) return 'coachLoop'
  return beat.cue
}

export function cueText(cue: Cue) {
  const [en, de] = lines[cue]
  return t(en, de)
}
