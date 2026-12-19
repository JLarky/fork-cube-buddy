import { faces, type Engine, type RGB } from '../engine'
import type { Draft } from '../setup'
import type { Tracked } from '../tracker'

// What Learn v2 remembers, apart from the `progress` of the other modes.
// It records the real cube and never a place in a planned solution, so new
// lessons can't make a saved cube wrong.
const key = 'learn'
const version = 1

export type Cube = {
  start: string // as confirmed on the review page
  turns: string[] // really done since then: R, U', F2, named by center (U is white)
  hold: string // the centers on top and in front, such as UF
  page: string // under #learn/, where to continue
  palette?: RGB[] // this cube's own colors, in URFDLB order
  setup?: Draft // the review that led here, to change the cube
}
export type Saved = {
  cube?: Cube
  // A cube being entered. It replaces `cube` only once it is confirmed.
  draft?: { setup: Draft; before?: Draft } // `before` comes back if this one is cancelled
}

// Used when the browser won't store anything: then a reload starts over.
let unsaved: string | undefined

export function load(engine: Engine): Saved {
  try {
    const saved = JSON.parse(unsaved ?? localStorage.getItem(key) ?? 'null')
    if (saved?.version !== version) return {}
    const { cube, draft } = saved
    return {
      cube: isCube(engine, cube) ? { ...cube, setup: isDraft(cube.setup) ? cube.setup : undefined } : undefined,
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
    localStorage.setItem(key, text)
    unsaved = undefined
  } catch {
    unsaved = text
  }
}
export const now = (engine: Engine, cube: Cube) =>
  cube.turns.length ? engine.apply(cube.start, cube.turns.join(' ')) : cube.start

// Saved data may be damaged or edited. Check all of it before using any.
const list = (v: unknown, ok: (item: any) => boolean, length?: number): boolean =>
  Array.isArray(v) && (length === undefined || v.length === length) && v.every(ok)
const isRGB = (v: unknown) => list(v, (n) => Number.isInteger(n) && n >= 0 && n < 256, 3)
const isFace = (v: unknown) => typeof v === 'string' && v.length === 1 && faces.includes(v)
const optional = (v: unknown, ok: (v: any) => boolean) => v === undefined || ok(v)
const isState = (v: unknown) =>
  typeof v === 'string' && /^[URFDLB?]{54}$/.test(v) && [...faces].every((f, i) => v[i * 9 + 4] === f)

function isCube(engine: Engine, v: any): v is Cube {
  return (
    isState(v?.start) &&
    engine.valid(v.start) &&
    list(v.turns, (m) => typeof m === 'string' && /^[URFDLB]['2]?$/.test(m)) &&
    /^([UD][RFLB]|[RL][UFDB]|[FB][URDL])$/.test(v.hold) &&
    typeof v.page === 'string' &&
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
