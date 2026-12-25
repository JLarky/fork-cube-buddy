import fs from 'node:fs'

const path = process.argv[2]
if (!path) {
  console.error('usage: node check.mjs engine.wasm')
  process.exit(2)
}

const bytes = fs.readFileSync(path)
const module = await WebAssembly.compile(bytes)
if (WebAssembly.Module.imports(module).length !== 0) {
  throw Error('wasm imports: ' + JSON.stringify(WebAssembly.Module.imports(module)))
}

const instance = await WebAssembly.instantiate(module)
const wasm = instance.exports
const decoder = new TextDecoder()
const encoder = new TextEncoder()
const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB'
const SOLVED2 = 'UUUURRRRFFFFDDDDLLLLBBBB'

function read(ptr) {
  return JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, ptr, wasm.output_len())))
}

function write(data) {
  const ptr = wasm.input() >>> 0
  new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data)
  return ptr
}

function command(...args) {
  const payload = JSON.stringify(args)
  write(encoder.encode(payload))
  return read(wasm.command(payload.length))
}

const first = wasm.input() >>> 0
if ((wasm.input() >>> 0) !== first) throw Error('input pointer moved')

if (command('nope') !== null) throw Error('unknown command')
if (command('apply', SOLVED, 'R') !== 'UUFUUFUUFRRRRRRRRRFFDFFDFFDDDBDDBDDBLLLLLLLLLUBBUBBUBB') {
  throw Error('apply')
}
if (command('valid', SOLVED) !== true) throw Error('valid solved')
if (command('valid', 'x') !== false) throw Error('valid bad')

const start = command('apply', SOLVED, 'R')
if (command('fast', SOLVED, SOLVED, '22') !== '') throw Error('fast solved')
if (command('fast', start, SOLVED, '22') !== "R'") throw Error('fast R')
if (command('fast', 'invalid', SOLVED, '22') !== null) throw Error('fast invalid')
if (command('fast', start, SOLVED, '22') !== "R'") throw Error('fast reuse')

if (command('two', SOLVED2, SOLVED2) !== '') throw Error('two solved')
const twoStart = command('apply', SOLVED2, 'R U')
const twoPath = command('two', twoStart, SOLVED2)
if (typeof twoPath !== 'string' || command('apply', twoStart, twoPath) === null) throw Error('two path')

if (command('optimal', SOLVED, SOLVED, '5') !== '') throw Error('optimal solved')
if (command('optimal', start, SOLVED, '3') !== "R'") throw Error('optimal R')

// Unported commands may still answer null. A real answer is also fine.
for (const name of ['solve', 'tricks', 'guided', 'suggest', 'big_problems', 'big_apply', 'big_start', 'big_step', 'rotations']) {
  command(name, name === 'rotations' ? SOLVED2 : SOLVED)
}

write(new Uint8Array(96 * 96 * 4))
const detect = read(wasm.detect_all(96, false))
if (detect !== null && !Array.isArray(detect)) throw Error('detect_all')
if (typeof wasm.tile_size(96) !== 'number') throw Error('tile_size')

if ((wasm.input() >>> 0) !== first) throw Error('input pointer moved after calls')

// Kept tables: first solves allocate, later solves must not grow memory.
command('fast', start, SOLVED, '22')
command('two', twoStart, SOLVED2)
command('optimal', start, SOLVED, '3')
const kept = wasm.memory.buffer.byteLength
for (let i = 0; i < 20; i++) {
  if (command('fast', start, SOLVED, '22') !== "R'") throw Error('fast kept')
  if (command('optimal', start, SOLVED, '3') !== "R'") throw Error('optimal kept')
}
if (wasm.memory.buffer.byteLength > kept) {
  throw Error('memory grew after tables were kept: ' + kept + ' -> ' + wasm.memory.buffer.byteLength)
}

console.log('ok', path, 'input', first, 'memory', kept)
