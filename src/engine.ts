import url from './engine.wasm?url'

export const faces = 'URFDLB'
export const solved = [...faces].map((c) => c.repeat(9)).join('')
export const solved2 = [...faces].map((c) => c.repeat(4)).join('')
// Facelets per face: 9 on the 3x3, 4 on the 2x2 (the state length tells).
export const per = (state: string) => state.length / 6
export const startOf = (face: string, n = 9) => faces.indexOf(face) * n
export const side = (state: string, face: string) =>
  state.slice(startOf(face, per(state)), startOf(face, per(state)) + per(state))
export type RGB = [number, number, number]
export type Detection = { colors: RGB[]; points: [number, number][]; confidence: number }
// A 2x2 corner: edges leave the vertex clockwise on screen, face k spans
// edges k and k+1. Stickers: at the vertex, along edge k, along edge k+1, far.
// Black colors are unread (covered, glare or seen edge-on).
export type Corner = { faces: { colors: RGB[]; points: [number, number][] }[]; vertex: [number, number]; confidence: number }
export type Assembly = { state: string; rotations: number[]; uncertain: string; alternatives: number }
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
interface Exports {
  memory: WebAssembly.Memory
  input(): number
  output_len(): number
  command(len: number): number
  detect_all(size: number, live: boolean): number
  detect_corner(size: number): number
  assemble(): number
}

export async function createEngine() {
  const { instance } = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer())
  const wasm = instance.exports as unknown as Exports
  const decoder = new TextDecoder(),
    encoder = new TextEncoder()
  function write(bytes: Uint8Array | Uint8ClampedArray) {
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
    rotations: (state: string): string[] => command('rotations', state),
    assemble(samples: RGB[], up: string): Assembly {
      if (samples.length !== 54 || up.length !== 6) throw Error('Expected six faces')
      write(new Uint8Array([...samples.flat(), ...encoder.encode(up)]))
      return read(wasm.assemble())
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
