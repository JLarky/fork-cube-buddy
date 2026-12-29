import { turnBig } from '../big-moves'
import { faces } from '../engine'
import { centerOf } from './big-visibility'

// Which side the camera should see next. Sides go by their place in the
// learner's hands, in the cube after the turn.
export type Tip = {
  side: string
  turn: string // the whole-cube turn that brings it to where the camera looks now
  fits: boolean // what we read so far fits the turn, and not the cube before it
  moreFront?: true
}

// From easy to hard to show, for a camera across from them or on their side.
export const order = (opposite?: boolean) => (opposite ? 'BRLUDF' : 'FRLUDB')

// The movement that brings `side` to the place that `from` has now.
export const tipTurn = (state: string, side: string, from: string) =>
  ['x', "x'", 'y', "y'", 'z', "z'", 'x2', 'y2'].find(m => centerOf(turnBig(state, m), from) === centerOf(state, side))!

// How the cube is held then: which of its sides are on top and in front.
export const heldAfter = (state: string, turn: string) => [...'UF']
  .map(f => [...faces].find(g => centerOf(state, g) === centerOf(turnBig(state, turn), f))).join('')
