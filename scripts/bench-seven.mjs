// cargo build --release --manifest-path engine/Cargo.toml --example seven
// npm run wasm
// node scripts/bench-seven.mjs native|wasm [first seed] [count]
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { runnerImport } from 'vite'

// Replay independently with the player's row and column permutations.
const { module: { turnBig } } = await runnerImport('./src/big-moves.ts', { configFile: false })
const solved = [...'URFDLB'].map(f => f.repeat(49)).join('')
const [, , mode, start = '1', count = '10'] = process.argv
function mix(seed) {
  let s = seed
  const pick = (list) => {
    s = (s * 48271) % 2147483647
    return list[Math.floor((s / 2147483647) * list.length)]
  }
  const moves = Array.from({ length: 200 }, () => {
    const pattern = pick(['F', 'Fw', '3Fw', '2F', '3F'])
    return pattern.replace('F', pick('URFDLB')) + pick(['', '2', "'"])
  })
  return turnBig(solved, ...moves)
}
const states = Array.from({ length: +count }, (_, i) => mix(+start + i))
const times = [], lengths = []
function replay(seconds, moves) {
  const i = lengths.length
  assert.equal(turnBig(states[i], ...moves), solved, 'seed ' + (+start + i))
  console.log(+start + i, moves.length, seconds)
  times.push(seconds)
  lengths.push(moves.length)
}
if (mode === 'native') {
  const solver = spawn('engine/target/release/examples/seven', [], { stdio: ['pipe', 'pipe', 'inherit'] })
  solver.stdin.end(states.join('\n') + '\n')
  for await (const line of createInterface({ input: solver.stdout })) {
    const [elapsed, ...moves] = line.split(' ')
    replay(+elapsed, moves)
  }
} else {
  assert.equal(mode, 'wasm')
  const wasm = await WebAssembly.compile(await readFile('src/engine.wasm'))
  const encoder = new TextEncoder(), decoder = new TextDecoder()
  let peak = 0
  for (const state of states) {
    const { exports: x } = await WebAssembly.instantiate(wasm)
    const command = (key, arg = '') => {
      const data = encoder.encode(JSON.stringify([key, arg]))
      const p = x.input()
      new Uint8Array(x.memory.buffer, p, data.length).set(data)
      const out = x.command(data.length)
      return JSON.parse(decoder.decode(new Uint8Array(x.memory.buffer, out, x.output_len())))
    }
    const began = performance.now()
    assert.ok(command('big_start', state))
    let step
    do {
      step = command('big_step')
    } while (step.more)
    replay((performance.now() - began) / 1000, step.stages.flatMap(s => s.moves))
    peak = Math.max(peak, x.memory.buffer.byteLength)
  }
  console.log('peak wasm bytes', peak)
}
assert.equal(lengths.length, states.length)
for (const [label, values] of Object.entries({ lengths, times })) {
  values.sort((a, b) => a - b)
  console.log(label, values.reduce((a, b) => a + b) / values.length, values[Math.ceil(values.length * 0.95) - 1], values.at(-1))
}
