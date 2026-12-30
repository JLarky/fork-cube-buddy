// Deterministic inputs shared by the recorder and engine build comparison.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { runnerImport } from 'vite'
export const { module: { turnBig } } = await runnerImport('./src/big-moves.ts', { configFile: false })

const enc = new TextEncoder(), dec = new TextDecoder()
export const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16)
// JSON text may differ only when parsed values match exactly, as in compare.mjs.
export function canonical(text) { const sort = x => Array.isArray(x) ? x.map(sort) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sort(x[k])])) : x; try { return JSON.stringify(sort(JSON.parse(text))) } catch { return text } }
export function generator(seed) {
  let state = seed * 7919 % 2147483647 || 1
  const random = () => (state = state * 48271 % 2147483647) / 2147483647
  const int = n => Math.floor(random() * n), pick = xs => xs[int(xs.length)]
  const turns = (count, n) => Array.from({ length: count }, () => pick(n === 7 ? ['F', 'Fw', '3Fw', '2F', '3F'] : n > 3 ? ['F', 'Fw', '2F'] : ['F']).replace('F', pick('URFDLB')) + pick(['', '2', "'"])).join(' ')
  return { random, int, pick, turns }
}
export const solved = n => [...'URFDLB'].map(f => f.repeat(n * n)).join('')
export function load(file) {
  const x = new WebAssembly.Instance(new WebAssembly.Module(file), {}).exports
  x.__wasm_call_ctors?.()
  const write = bytes => { const p = x.input() >>> 0; new Uint8Array(x.memory.buffer, p, bytes.length).set(bytes) }
  const read = ptr => dec.decode(new Uint8Array(x.memory.buffer, ptr >>> 0, x.output_len()))
  return { x, command(...args) { const bytes = enc.encode(JSON.stringify(args)); write(bytes); return read(x.command(bytes.length)) },
    call(name, bytes, ...args) { write(bytes); const value = x[name](...args); return name === 'tile_size' ? String(value) : read(value) } }
}
export async function photos(size = 256, sample = false) {
  const names = []
  async function walk(dir) { for (const ent of (await readdir(dir, { withFileTypes: true })).sort((a,b) => a.name.localeCompare(b.name))) { const p = `${dir}/${ent.name}`; if (ent.isDirectory()) { if (ent.name !== 'engine') await walk(p) } else if (/\.jpe?g$/i.test(ent.name)) names.push(p) } }
  await walk('tests/fixtures'); names.push('scripts/live-frame.jpg')
  const selected = sample ? names.filter((name, i) => name.startsWith('tests/fixtures/big/') || name === 'scripts/live-frame.jpg' || (name.startsWith('tests/fixtures/two/') && i % 40 === 0)) : names
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const out = []
    for (const name of selected) {
      const base64 = (await readFile(name)).toString('base64')
      const pixels = await page.evaluate(async ({ base64, size }) => {
        const image = new Image(); image.src = 'data:image/jpeg;base64,' + base64; await image.decode()
        const side = Math.min(image.width, image.height), canvas = document.createElement('canvas'); canvas.width = canvas.height = size
        const c = canvas.getContext('2d'); c.drawImage(image, 0, 0, side, side, 0, 0, size, size)
        const data = c.getImageData(0, 0, size, size).data; let binary = ''; for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192)); return btoa(binary)
      }, { base64, size })
      out.push({ name, bytes: new Uint8Array(Buffer.from(pixels, 'base64')) })
    }
    return out
  } finally { await browser.close() }
}
// A cube of n×n stickers in random pose and light on a noisy background.
export function drawing(size, n, { random, int, pick }) {
  const p = new Uint8Array(size * size * 4), paint = [[230, 228, 215], [176, 34, 30], [40, 160, 74], [238, 214, 52], [236, 118, 34], [44, 90, 200]]
  const back = [int(200), int(200), int(200)], noise = pick([4, 12, 30])
  const [x, y, z] = [random() * 1.4 - 0.7, random() * 1.4 - 0.7, random() * 0.8 - 0.4], [c1, s1, c2, s2, c3, s3] = [x, y, z].flatMap((t) => [Math.cos(t), Math.sin(t)])
  const R = [[c2 * c3, -c2 * s3, s2], [c1 * s3 + s1 * s2 * c3, c1 * c3 - s1 * s2 * s3, -s1 * c2], [s1 * s3 - c1 * s2 * c3, s1 * c3 + c1 * s2 * s3, c1 * c2]]
  const h = size * (0.18 + random() * 0.14), sticker = Array.from({ length: 6 * n * n }, () => pick(paint)), light = [1, 0.85, 0.7, 0.9, 0.8, 0.75]
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let color = back, best = -1e9
    for (let k = 0; k < 3; k++) for (const sign of [-1, 1]) {
      const nz = R[2][k] * sign
      if (nz <= 0.05) continue
      const dx = (px - size / 2) / h, dy = (py - size / 2) / h, dz = (sign - R[0][k] * dx - R[1][k] * dy) / R[2][k]
      const q = [0, 1, 2].map((j) => R[0][j] * dx + R[1][j] * dy + R[2][j] * dz), [u, v] = [q[(k + 1) % 3], q[(k + 2) % 3]]
      if (Math.abs(u) > 1 || Math.abs(v) > 1 || dz < best) continue
      best = dz
      const gu = ((u + 1) / 2) * n, gv = ((v + 1) / 2) * n, side = k * 2 + (sign > 0 ? 1 : 0), i = Math.min(n - 1, Math.floor(gu)), j = Math.min(n - 1, Math.floor(gv))
      const edge = Math.min(gu - i, 1 - gu + i, gv - j, 1 - gv + j)
      color = edge < 0.07 ? [18, 18, 20] : sticker[(side * n + i) * n + j].map((c) => c * light[side])
    }
    for (let c = 0; c < 3; c++) p[(py * size + px) * 4 + c] = Math.max(0, Math.min(255, color[c] + (random() - 0.5) * noise))
    p[(py * size + px) * 4 + 3] = 255
  }
  return p
}


export async function run(engine, visit) {
  const cmd = async (label, seed, ...args) => visit({ label, seed, args, answer: engine.command(...args) })
  const call = async (label, seed, bytes, name, ...args) => visit({ label, seed, answer: engine.call(name, bytes, ...args) })
  await cmd('big_step', 0, 'big_step', '')
  for (const seed of [1, 2, 3, 4]) {
    const rng = generator(seed)
    for (const n of [2, 3, 4, 5, 6, 7, 8, 9]) {
      const moves = rng.turns(8, n), s = turnBig(solved(n), ...moves.split(' '))
      await cmd('big_apply', seed, 'big_apply', solved(n), moves)
      await cmd('big_problems', seed, 'big_problems', s)
      await cmd('big_apply invalid', seed, 'big_apply', s, 'Q')
      if (n === 2) { await cmd('two', seed, 'two', s, solved(n)); await cmd('rotations', seed, 'rotations', s) }
      if (n === 3) {
        for (const name of ['valid', 'solve', 'tricks', 'suggest']) await cmd(name, seed, name, s)
        await cmd('apply', seed, 'apply', s, rng.turns(4, n))
        await cmd('fast', seed, 'fast', s, solved(n), '21')
        await cmd('optimal', seed, 'optimal', s, s, '3')
        await cmd('guided', seed, 'guided', s, '', '', '')
      }
    }
    for (const name of ['valid', 'solve', 'tricks', 'suggest', 'big_problems', 'big_start']) await cmd(name + ' invalid', seed, name, 'invalid')
    await cmd('fast invalid', seed, 'fast', 'invalid', solved(3), 'x')
    await cmd('two invalid', seed, 'two', 'invalid', solved(2))
    await cmd('unknown', seed, 'unknown', '')
    for (const n of [3, 5, 7]) {
      const colors = [[230,228,215],[176,34,30],[40,160,74],[238,214,52],[236,118,34],[44,90,200]]
      const state = turnBig(solved(n), ...rng.turns(12, n).split(' '))
      const pixels = [...state].flatMap(face => colors['URFDLB'.indexOf(face)].map(v => Math.max(0, Math.min(255, v + rng.int(11) - 5))))
      const bytes = Uint8Array.from([...pixels, ...enc.encode('BUUFUU')])
      if (n === 3) await call('assemble', seed, bytes, 'assemble')
      await call('assemble_big' + n, seed, bytes, 'assemble_big', n)
    }
  }
  // The striped seven has ambiguous face rotations until its edges are considered.
  const stripes = ['RW GW RW GW RW GW RW', 'YR BR YR BR YR GO YR', 'GO WB GO YG GO YG GO', 'OY BY OY BY OY BY OY', 'WO BR WO GO WO GO WO', 'BR WB BR WB BR YG BR']
  const palette = [[247,241,238],[225,21,28],[5,194,110],[252,216,39],[251,114,13],[22,101,236]]
  const striped = Uint8Array.from([...stripes.flatMap(face => face.split(' ').flatMap(row => Array.from({length:7}, (_, i) => palette['WRGYOB'.indexOf(row[i % 2])]).flat())), ...enc.encode('??????')])
  await call('assemble_big7 striped', 0, striped, 'assemble_big', 7)
  await call('assemble_big invalid size', 0, new Uint8Array(1), 'assemble_big', 10)
  for (const n of [5, 7]) {
    const moves = n === 7 ? generator(1).turns(200, 7) : 'R U F'
    const s = turnBig(solved(n), ...moves.split(' '))
    await cmd('big_start' + n, 1, 'big_start', s)
    for (let i = 0; ; i++) { if (i === 5000) throw Error(`the ${n}x${n} search did not end`); const answer = engine.command('big_step', ''); await visit({ label: 'big_step' + n, seed: 1, state: s, answer, full: true }); if (!JSON.parse(answer)?.more) break }
  }
  for (const {name, bytes} of await photos(256, true)) {
    await visit({ label: 'pixels ' + name, seed: 0, answer: hash(bytes), full: true })
    for (const live of [0, 1]) await call('detect_all ' + name + ' live=' + live, 0, bytes, 'detect_all', 256, live)
    await call('detect_corner ' + name, 0, bytes, 'detect_corner', 256)
    for (const n of [5, 7]) await call('detect_big' + n + ' ' + name, 0, bytes, 'detect_big', 256, n)
    await call('tile_size ' + name, 0, bytes, 'tile_size', 256)
  }
  for (const n of [2, 3, 5, 7]) {
    const pixels = drawing(256, n, generator(n))
    for (const live of [0, 1]) await call(`detect_all drawing${n} live=${live}`, n, pixels, 'detect_all', 256, live)
    await call('detect_corner drawing' + n, n, pixels, 'detect_corner', 256)
    for (const size of [5, 7]) await call(`detect_big${size} drawing${n}`, n, pixels, 'detect_big', 256, size)
    await call('tile_size drawing' + n, n, pixels, 'tile_size', 256)
  }
  const bytes = new Uint8Array(64 * 64 * 4)
  for (const live of [0, 1]) await call('detect_all blank live=' + live, 0, bytes, 'detect_all', 64, live)
  await call('detect_corner blank', 0, bytes, 'detect_corner', 64)
  for (const n of [5, 7]) await call('detect_big' + n + ' blank', 0, bytes, 'detect_big', 64, n)
  await call('tile_size blank', 0, bytes, 'tile_size', 64)
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw Error('usage: node scripts/record-engine-answers.mjs FILE.wasm')
  const rows = []
  await run(load(await readFile(process.argv[2])), row => { const {label, seed, answer, full} = row; rows.push({label, seed, hash: hash(answer), canonical: hash(canonical(answer)), ...(full || label.startsWith('big_start') || rows.length < 12 ? {answer} : {})}) })
  await mkdir('tests/fixtures/engine', { recursive: true })
  await writeFile('tests/fixtures/engine/answers.json', JSON.stringify(rows, null, 2) + '\n')
  console.log(`recorded ${rows.length} answers`)
}
