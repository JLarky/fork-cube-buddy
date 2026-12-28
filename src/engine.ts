import url from './engine.wasm?url'

export const faces = 'URFDLB'
export const solved = [...faces].map((c) => c.repeat(9)).join('')
export const solved2 = [...faces].map((c) => c.repeat(4)).join('')
// Facelets per face: 9 on the 3x3, 4 on the 2x2, n² on a big cube (the
// state length tells).
export const per = (state: string) => state.length / 6
export const startOf = (face: string, n = 9) => faces.indexOf(face) * n
export const side = (state: string, face: string) =>
  state.slice(startOf(face, per(state)), startOf(face, per(state)) + per(state))
export type RGB = [number, number, number]
// `outer` is the width of the outer rows, in inner ones: often wider from 6x6 up.
export type Detection = { colors: RGB[]; points: [number, number][]; confidence: number; outer?: number; junction?: boolean; neighbor?: boolean }
// A 2x2 corner: edges leave the vertex clockwise on screen, face k spans
// edges k and k+1. Stickers: at the vertex, along edge k, along edge k+1, far.
// Black colors are unread (covered, glare or seen edge-on).
export type Corner = { faces: { colors: RGB[]; points: [number, number][] }[]; vertex: [number, number]; confidence: number }
export type Assembly = {
  state: string
  rotations: number[]
  uncertain: string // sides with doubtful colors
  alternatives: number
  loose: string // sides whose rotations differ among the cubes that fit
  seam: string // two neighbors to see together next
}
export type Trick = {
  id: string
  stage: number
  goal: string
  hold: string
  frame: string // canonical face for each of the child's local URFDLB faces
  setup: string
  moves: string
  pieces: string[]
  finishes: boolean // reaches this stage's goal, rather than setting it up
  loses: number[]
}
export type Lesson = { stage: number; goal: string; moves: string; piece: string; trick?: Trick }
// One step of a big cube search: the best route so far, in stages.
export type BigStep = {
  more: boolean
  progress: number
  stages: { kind: 'reduce' | 'finish'; moves: string[] }[] | null
}
interface Exports {
  memory: WebAssembly.Memory
  input(): number
  output_len(): number
  command(len: number): number
  detect_all(size: number, live: boolean): number
  detect_corner(size: number): number
  detect_big(size: number, n: number): number
  tile_size(size: number): number
  assemble(): number
  assemble_big(n: number): number
}

export async function createEngine() {
  const { instance } = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer())
  const wasm = instance.exports as unknown as Exports
  const decoder = new TextDecoder(),
    encoder = new TextEncoder()
  function write(bytes: Uint8Array | Uint8ClampedArray) {
    // The engine's input buffer holds 1 MiB, a 512×512 picture.
    if (bytes.length > 1024 * 1024) throw Error('Input too large')
    const ptr = wasm.input()
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
  }
  function read(ptr: number) {
    return JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, ptr, wasm.output_len())))
  }
  function command(...args: string[]) {
    const input = encoder.encode(JSON.stringify(args))
    write(input)
    return read(wasm.command(input.length))
  }
  return {
    valid: (state: string): boolean => command('valid', state),
    // Why a 5x5 or 7x7 state can't be a real cube: 'outline' (corners,
    // middle edges), 'wings', 'centers' or 'size'. Empty when it can.
    bigProblems: (state: string): string[] => command('big_problems', state),
    // Moves on any n×n state in WCA notation (Rw, 3Rw, 3R), null on a bad one.
    bigApply: (state: string, moves: string): string | null => command('big_apply', state, moves),
    fast: (start: string, goal: string, limit: number): string | null =>
      command('fast', start, goal, String(limit)),
    optimal: (start: string, goal: string, limit: number): string | null =>
      command('optimal', start, goal, String(limit)),
    solve: (state: string): Lesson[] | null => command('solve', state),
    tricks: (state: string): { done: boolean[]; options: Trick[] } => command('tricks', state),
    guided: (state: string, goal: string, piece: string, moves: string): Trick | null =>
      command('guided', state, goal, piece, moves),
    suggest: (state: string): Trick[] | null => command('suggest', state),
    apply: (state: string, moves: string): string => command('apply', state, moves),
    // 2x2: optimal U/R/F turns to the goal, held any way (null if impossible).
    two: (start: string, goal = solved2): string | null => command('two', start, goal),
    // 5x5 or 7x7: start a search (false if no real cube looks like this), then step
    // until there is no `more`. Building its tables takes about 100 MB, so use
    // an engine of its own.
    bigStart: (state: string): boolean => command('big_start', state),
    bigStep: (): BigStep => command('big_step', ''),
    rotations: (state: string): string[] => command('rotations', state),
    assemble(samples: RGB[], up: string): Assembly {
      if (samples.length !== 54 || up.length !== 6) throw Error('Expected six faces')
      write(new Uint8Array([...samples.flat(), ...encoder.encode(up)]))
      return read(wasm.assemble())
    },
    // Odd big cubes (5x5, 7x7): n×n samples per side, URFDLB centre order.
    assembleBig(samples: RGB[], n: number, up: string): Assembly {
      if (samples.length !== 6 * n * n || up.length !== 6) throw Error('Expected six faces')
      write(new Uint8Array([...samples.flat(), ...encoder.encode(up)]))
      return read(wasm.assemble_big(n))
    },
    // Whole n×n sides of a big cube; colors and points are row-major.
    detectBig(frame: ImageData, n: number): Detection[] {
      if (frame.width !== frame.height || frame.width > 512) throw Error('Invalid frame size')
      write(frame.data)
      return read(wasm.detect_big(frame.width, n))
    },
    // A cube's tiles as a share of the picture, 0 if it shows none. Tells why
    // no whole side was found.
    tileSize(frame: ImageData): number {
      if (frame.width !== frame.height || frame.width > 512) throw Error('Invalid frame size')
      write(frame.data)
      return wasm.tile_size(frame.width)
    },
    detectCorner(frame: ImageData): Corner[] {
      if (frame.width !== frame.height || frame.width > 512) throw Error('Invalid frame size')
      write(frame.data)
      return read(wasm.detect_corner(frame.width))
    },
    detectAll(frame: ImageData, live = false): Detection[] {
      if (frame.width !== frame.height || frame.width > 512) throw Error('Invalid frame size')
      write(frame.data)
      return read(wasm.detect_all(frame.width, live))
    },
  }
}
export type Engine = Awaited<ReturnType<typeof createEngine>>
