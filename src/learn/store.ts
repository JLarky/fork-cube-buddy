import { faces, type Engine, type RGB } from '../engine'
import type { Draft } from '../setup'
import type { Tracked } from '../tracker'

// What Learn v2 remembers, apart from the `progress` of the other modes.
// The address names the cube and wins over anything stored. sessionStorage
// adds what belongs to this tab; localStorage only offers the last confirmed
// cube to a new tab. All record the real cube and never a place in a planned solution, so new
// lessons can't make a saved cube wrong.
const key = 'learn'
const version = 1

export type Cube = {
  start: string // as confirmed on the review page
  turns: string[] // really done since then: R, U', F2, named by center (U is white)
  hold: string // the centers on top and in front, such as UF
  found?: string[] // in the first lesson
  from?: string // the hold before turning the cube over for the cross
  edges?: number[] // how many turns were made before each white edge so far
  palette?: RGB[] // this cube's own colors, in URFDLB order
  setup?: Draft // the review that led here, to change the cube
}
export type Saved = {
  cube?: Cube
  // A cube being entered. It replaces `cube` only once it is confirmed.
  draft?: { setup: Draft; before?: Draft } // `before` comes back if this one is cancelled
}

// Used when the browser won't store anything: then a reload only keeps the address.
let unsaved: string | undefined

export function load(engine: Engine): Saved {
  try {
    const saved = JSON.parse(unsaved ?? sessionStorage.getItem(key) ?? 'null')
    const { cube, draft } = saved?.version === version ? saved : {}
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
  if (saved?.version !== version || !isCube(engine, saved.cube)) return
  const { start, turns, hold } = saved.cube
  return { start, turns, hold }
}
export function offer({ start, turns, hold }: Cube) {
  try {
    localStorage.setItem(key, JSON.stringify({ version, cube: { start, turns, hold } }))
  } catch {
    // The address still has it.
  }
}

// cube/<hold>/<54 letters>/<turns>, such as cube/UF/UUU…BBB/RU'F2
export const address = ({ start, turns, hold }: Cube) =>
  ['cube', hold, start, ...(turns.length ? [turns.join('')] : [])].join('/')
export function fromAddress(engine: Engine, path: string): Cube | undefined {
  const [, hold, start, moves = ''] = path.replaceAll('%27', "'").split('/')
  const turns: string[] = moves.match(/[URFDLB]['2]?/g) ?? []
  const cube = { start, turns, hold }
  return turns.join('') === moves && isCube(engine, cube) ? cube : undefined
}
export const now = (engine: Engine, cube: Cube) =>
  cube.turns.length ? engine.apply(cube.start, cube.turns.join(' ')) : cube.start

// Saved data may be damaged or edited. Check all of it before using any.
const list = (v: unknown, ok: (item: any) => boolean, length?: number): boolean =>
  Array.isArray(v) && (length === undefined || v.length === length) && v.every(ok)
const isRGB = (v: unknown) => list(v, (n) => Number.isInteger(n) && n >= 0 && n < 256, 3)
const isFace = (v: unknown) => typeof v === 'string' && v.length === 1 && faces.includes(v)
const optional = (v: unknown, ok: (v: any) => boolean) => v === undefined || ok(v)
const isHold = (v: unknown) => typeof v === 'string' && /^([UD][RFLB]|[RL][UFDB]|[FB][URDL])$/.test(v)
const isState = (v: unknown) =>
  typeof v === 'string' && /^[URFDLB?]{54}$/.test(v) && [...faces].every((f, i) => v[i * 9 + 4] === f)

function isCube(engine: Engine, v: any): v is Cube {
  return (
    isState(v?.start) &&
    engine.valid(v.start) &&
    list(v.turns, (m) => typeof m === 'string' && /^[URFDLB]['2]?$/.test(m)) &&
    isHold(v.hold) &&
    optional(v.from, isHold) &&
    optional(v.edges, (e) => e.length > 0 && list(e, (n) => Number.isInteger(n) && n >= 0)) &&
    optional(v.found, (f) => list(f, (p) => typeof p === 'string')) &&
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
