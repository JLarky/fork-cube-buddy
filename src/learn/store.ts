import { faces, type Engine, type RGB } from '../engine'
import type { Draft } from '../setup'
import type { Tracked } from '../tracker'

// What Learn v2 remembers, apart from the `progress` of the other modes.
// The address holds the cube and the exact place in the lesson, and wins over
// anything stored. sessionStorage adds what belongs to this tab; localStorage
// only offers the last confirmed cube to a new tab.
const key = 'learn'
const version = 1

export type Cube = {
  start: string // as confirmed on the review page
  before: string[] // turns from then to the lesson: R, U', F2, named by center (U is white)
  made: string[] // turns made in the lesson
  step: string // e.g. cross, find-green-orange, green-orange, layers
  hold: string // the centers on top and in front, such as UF
  startHold?: string // Live can restart in any yellow-up hold
  previous?: Cube // the place before Live found a different cube
  reached?: { step: string; made: string[] } // the furthest place, to jump back to
  realStep?: string // screen to return to after looking back
  real?: string[] // `made` on the real cube, as far as we know
  grip?: string // `hold` of the real cube, as far as we know
  palette?: RGB[] // this cube's own colors, in URFDLB order
  setup?: Draft // the review that led here, to change the cube
}
type Saved = {
  cube?: Cube
  // A cube being entered. It replaces `cube` only once it is confirmed.
  draft?: { setup: Draft; before?: Draft } // `before` comes back if this one is cancelled
}

// Used when the browser won't store anything: then a reload only keeps the address.
let unsaved: string | undefined

export function load(engine: Engine): Saved {
  try {
    const saved = JSON.parse(unsaved ?? sessionStorage.getItem(key) ?? 'null')
    const { cube: old, draft } = saved?.version === version ? saved : {}
    const cube = old && upgrade(old)
    return {
      cube: isCube(engine, cube)
        ? { ...cube, setup: isDraft(cube.setup) ? cube.setup : undefined }
        : lastCube(engine),
      draft: isDraft(draft?.setup)
        ? { setup: draft.setup, before: isDraft(draft.before) ? draft.before : undefined }
        : undefined,
    }
  } catch {
    return {}
  }
}
export function save(engine: Engine, changes: Saved) {
  if (changes.cube) offer(changes.cube)
  const text = JSON.stringify({ version, ...load(engine), ...changes })
  try {
    sessionStorage.setItem(key, text)
    unsaved = undefined
  } catch {
    unsaved = text
  }
}
function lastCube(engine: Engine): Cube | undefined {
  const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
  const cube = saved?.version === version && saved.cube && upgrade(saved.cube)
  if (!isCube(engine, cube)) return
  return cube
}
// Before lessons had steps, all turns were in one list. Later they began with
// a step to find the pieces.
const upgrade = ({ turns, found, ...old }: any) => {
  const cube = { before: turns ?? [], made: [], step: 'yellow', ...old }
  if (cube.step === 'find') cube.step = 'yellow'
  if (cube.reached?.step === 'find') cube.reached = undefined
  return cube
}
function offer({ start, before, made, hold, step, startHold, real, grip, realStep, reached, palette }: Cube) {
  try {
    localStorage.setItem(key, JSON.stringify({ version, cube: { start, before, made, hold, step, startHold, real, grip, realStep, reached, palette } }))
  } catch {
    // The address still has it.
  }
}

// cube/<hold>/<54 letters>/<turns before>/<step>/<turns made>, such as
// cube/DF/UUU…BBB/RU'F2/green/D'L', with - for no turns before. People
// edit this by hand: settle() in steps.ts makes the rest fit the turns.
export const address = ({ start, before, made, hold, step, startHold }: Cube) =>
  ['cube', hold, start, before.join('') || '-', step, ...(startHold ? [made.join('') || '-', startHold] : made.length ? [made.join('')] : [])].join('/')
export function fromAddress(engine: Engine, path: string): Cube | undefined {
  const [, hold, start, first = '', step = '', then = '', startHold] = path.replaceAll('%27', "'").split('/')
  const read = (moves: string): string[] => moves.match(/[URFDLB]['2]?/g) ?? []
  const cube = { start, before: read(first), made: read(then), hold, step, startHold }
  const whole = cube.before.join('') === first.replace(/^-$/, '') && cube.made.join('') === then.replace(/^-$/, '')
  return whole && isCube(engine, cube) ? cube : undefined
}
export function now(engine: Engine, { start, before, made }: Cube) {
  const turns = [...before, ...made]
  return turns.length ? engine.apply(start, turns.join(' ')) : start
}

// Saved data may be damaged or edited. Check all of it before using any.
const list = (v: unknown, ok: (item: any) => boolean, length?: number): boolean =>
  Array.isArray(v) && (length === undefined || v.length === length) && v.every(ok)
const isRGB = (v: unknown) => list(v, (n) => Number.isInteger(n) && n >= 0 && n < 256, 3)
const isFace = (v: unknown) => typeof v === 'string' && v.length === 1 && faces.includes(v)
const optional = (v: unknown, ok: (v: any) => boolean) => v === undefined || ok(v)
const isHold = (v: unknown) => typeof v === 'string' && /^([UD][RFLB]|[RL][UFDB]|[FB][URDL])$/.test(v)
const isTurns = (v: unknown) => list(v, (m) => typeof m === 'string' && /^[URFDLB]['2]?$/.test(m))
const isState = (v: unknown) =>
  typeof v === 'string' && /^[URFDLB?]{54}$/.test(v) && [...faces].every((f, i) => v[i * 9 + 4] === f)

function isCube(engine: Engine, v: any): v is Cube {
  return (
    isState(v?.start) &&
    engine.valid(v.start) &&
    isTurns(v.before) &&
    isTurns(v.made) &&
    typeof v.step === 'string' &&
    isHold(v.hold) &&
    optional(v.startHold, h => typeof h === 'string' && /^D[RFLB]$/.test(h)) &&
    optional(v.previous, c => !c?.previous && isCube(engine, c)) &&
    optional(v.realStep, s => typeof s === 'string') &&
    optional(v.real, isTurns) &&
    optional(v.grip, isHold) &&
    optional(v.reached, (r) => typeof r?.step === 'string' && isTurns(r.made)) &&
    optional(v.palette, (p) => list(p, isRGB, 6))
  )
}
const isPainting = (v: any) =>
  isState(v?.state) && isFace(v.face) && isFace(v.paint) && list(v.history, isState)
function isDraft(v: any): v is Draft {
  return (
    isPainting(v) &&
    typeof v.source === 'string' &&
    ['scan', 'paint', 'review'].includes(v.mode) &&
    [v.editing, v.retaking, v.lowConfidence].every((b) => typeof b === 'boolean') &&
    optional(v.beforeRandom, isPainting) &&
    !!v.samples &&
    Object.entries(v.samples).every(([f, side]) => isFace(f) && list(side, isRGB, 9)) &&
    optional(v.centers, (c) => list(c, isRGB, 6)) &&
    optional(v.tracker, isTracked)
  )
}
function isTracked(v: any): v is Tracked {
  return (
    Number.isInteger(v?.frame) &&
    list(
      v.tracks,
      (t) =>
        Number.isInteger(t?.last) &&
        t.views?.length > 0 &&
        list(t.views, (r) => list(r?.colors, isRGB, 9) && Number.isFinite(r.score) && Number.isInteger(r.frame)) &&
        list(t.links, (l) => list(l, () => true, 2) && l[0] in v.tracks && list(l[1], Number.isFinite, 4)),
    )
  )
}

// Back can move through several screens before a physical turn is undone.
// Retrace the actual moves to the common prefix, then follow the selected path.
export function correction({ real, made, grip, hold }: Cube) {
  if (!real) return
  let i = 0
  while (i < real.length && real[i] === made[i]) i++
  const undo = real.length > i
  if (!undo && i === made.length) return
  const last = real.at(-1)!
  const move = !undo ? made[i] : last.endsWith('2') ? last : last.endsWith("'") ? last[0] : last + "'"
  return { hold: grip ?? hold, move, undo, after: undo ? real.slice(0, -1) : made.slice(0, i + 1) }
}
