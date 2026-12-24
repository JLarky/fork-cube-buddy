// Feeds the same input to two engine builds and compares every answer.
//   node compare.mjs rust.wasm blood.wasm [area,area|all] [seed] [scale]
// Areas: cube fast big search5 search7 scan assemble. No area may differ.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { performance } from 'node:perf_hooks'

const [, , fileA, fileB, areaArg = 'all', seedArg = '1', scaleArg = '1'] = process.argv
let seed = (Number(seedArg) * 7919) % 2147483647 || 1
const scale = Number(scaleArg)
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const int = (n) => Math.floor(random() * n)
const pick = (l) => l[int(l.length)]
const enc = new TextEncoder(), dec = new TextDecoder()
const fixtures = new URL('../tests/fixtures/', import.meta.url).pathname

function load(file) {
  const x = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(file)), {}).exports
  const write = (b) => { const p = x.input() >>> 0; new Uint8Array(x.memory.buffer, p, b.length).set(b) }
  const read = (p) => dec.decode(new Uint8Array(x.memory.buffer, p >>> 0, x.output_len()))
  return {
    time: {}, x,
    command(...a) { const b = enc.encode(JSON.stringify(a)); write(b); return read(x.command(b.length)) },
    call(name, bytes, ...args) { write(bytes); const r = x[name](...args); return name === 'tile_size' ? String(r) : read(r) },
  }
}
const a = load(fileA), b = load(fileB)
const count = {}, bad = {}, text = {}, found = {}, ties = {}
function close(p, q) {
  if (typeof p === 'number' && typeof q === 'number') return p === q
  if (p === null || q === null || typeof p !== 'object' || typeof q !== 'object') return p === q
  const k = Object.keys(p), l = Object.keys(q)
  return Array.isArray(p) === Array.isArray(q) && k.length === l.length && k.every((i) => i in q && close(p[i], q[i]))
}
// `tie(a, b)` may accept another answer that is provably as good.
function both(what, run, tie) {
  const answer = [a, b].map((e) => {
    const t = performance.now()
    let r
    try { r = run(e) } catch (error) { r = 'THREW ' + String(error).slice(0, 80) }
    ;(e.time[what] ??= []).push(performance.now() - t)
    return r
  })
  count[what] = (count[what] ?? 0) + 1
  // A crash on both sides is no evidence of agreement: count it separately.
  if (answer[0].startsWith('THREW') && answer[1].startsWith('THREW')) { count[what + ' (both threw)'] = (count[what + ' (both threw)'] ?? 0) + 1; return null }
  if (!['null', '[]', 'false', '0', '""'].includes(answer[0])) found[what] = (found[what] ?? 0) + 1
  let same = answer[0] === answer[1]
  if (!same && !answer.some((r) => r.startsWith('THREW'))) {
    same = close(JSON.parse(answer[0]), JSON.parse(answer[1]))
    if (same) text[what] = (text[what] ?? 0) + 1
    else if (tie?.(JSON.parse(answer[0]), JSON.parse(answer[1]))) { same = true; ties[what] = (ties[what] ?? 0) + 1 }
  }
  if (!same) { bad[what] = (bad[what] ?? 0) + 1; if (bad[what] <= 2) console.log(`DIFF ${what} #${count[what]}\n  A ${answer[0].slice(0, 300)}\n  B ${answer[1].slice(0, 300)}`) }
  return answer[0].startsWith('THREW') ? null : JSON.parse(answer[0])
}
const cmd = (what, ...args) => both(what, (e) => e.command(what, ...args))

const solvedN = (n) => [...'URFDLB'].map((f) => f.repeat(n * n)).join('')
const turns3 = (n, faces = 'URFDLB') => Array.from({ length: n }, () => pick(faces) + pick(['', '2', "'"])).join(' ')
const turnsN = (n, size) => Array.from({ length: n }, () => {
  const p = pick(size === 7 ? ['F', 'Fw', '3Fw', '2F', '3F'] : size > 3 ? ['F', 'Fw', '2F'] : ['F'])
  return p.replace('F', pick('URFDLB')) + pick(['', '2', "'"])
}).join(' ')
const mixed = (n, moves) => JSON.parse(a.command('big_apply', solvedN(n), moves))
const spoil = (s) => { const c = [...s]; const i = int(c.length), j = int(c.length); [c[i], c[j]] = [c[j], c[i]]; return c.join('') }

const areas = {
  cube() {
    for (let i = 0; i < 300 * scale; i++) {
      const s = JSON.parse(a.command('apply', solvedN(3), turns3(i % 3 ? int(30) : int(6))))
      cmd('apply', s, turns3(int(20))); cmd('valid', s); cmd('valid', spoil(s)); cmd('solve', s); cmd('solve', spoil(s))
      const { options } = cmd('tricks', s) ?? { options: [] }
      const more = cmd('suggest', s) ?? []
      for (const t of [...options, ...more].slice(0, 6)) {
        cmd('guided', s, t.goal, t.pieces[0] ?? '', t.moves); cmd('guided', s, t.goal, pick(t.pieces.length ? t.pieces : ['']), turns3(3))
      }
      if (i % 4 === 0) cmd('optimal', s, JSON.parse(a.command('apply', s, turns3(int(7)))), String(7))
      const t = JSON.parse(a.command('apply', s, turns3(4))); cmd('optimal', s, t, '3')
      const two = mixed(2, turnsN(int(14), 2)), goal = mixed(2, turnsN(int(14), 2))
      cmd('two', two, i % 2 ? goal : solvedN(2)); cmd('two', spoil(two), goal); cmd('rotations', two)
    }
    for (const s of ['', 'U', 'X'.repeat(54), 'é'.repeat(27), solvedN(3)]) for (const c of ['valid', 'solve', 'tricks', 'suggest']) cmd(c, s)
    cmd('nonsense', 'x')
  },
  fast() {
    for (let i = 0; i < 400 * scale; i++) {
      const s = JSON.parse(a.command('apply', solvedN(3), turns3(i % 4 ? 30 : int(7))))
      const g = i % 3 ? solvedN(3) : JSON.parse(a.command('apply', solvedN(3), turns3(30)))
      cmd('fast', s, g, pick(['20', '21', '22', '25', 'x'])); if (i % 10 === 0) cmd('fast', spoil(s), g, '21')
    }
  },
  big() {
    for (let i = 0; i < 60 * scale; i++) for (const n of [2, 3, 4, 5, 6, 7, 9]) {
      const s = mixed(n, turnsN(int(25), n))
      cmd('big_problems', s); cmd('big_problems', spoil(s)); cmd('big_apply', s, turnsN(10, n)); cmd('big_apply', s, pick(['', 'R Q', '9Rw', "3Rw'", '2R2', 'Rw2 3U', "R3'"]))
    }
    for (const s of ['', 'U', 'Z'.repeat(150)]) { cmd('big_problems', s); cmd('big_apply', s, 'R') }
  },
  search5() { for (let i = 0; i < 2 * scale; i++) search(5, i % 2 === 1 ? turnsN(4, 5) : turnsN(200, 5)) },
  search7() { for (let i = 0; i < 1 * scale; i++) search(7, i % 2 === 1 ? turnsN(4, 7) : turnsN(200, 7)) },
  scan() {
    const pictures = []
    const add = (path, sizes) => { for (const size of sizes) pictures.push([photo(path, size), size]) }
    for (const n of ['5', '7']) for (const f of 'URFDLB') add(`big/${n}/${f}.jpg`, [256, 384])
    const two = readdirSync(fixtures + 'two', { recursive: true }).filter((f) => String(f).endsWith('.jpg'))
    for (let i = 0; i < 30 * scale; i++) add('two/' + pick(two), [i % 2 ? 256 : 320])
    for (let i = 0; i < 60 * scale; i++) { const size = pick([96, 200, 256, 320]); pictures.push([drawing(size, pick([2, 3, 3, 3, 5, 7])), size]) }
    pictures.push([new Uint8Array(64 * 64 * 4), 64], [new Uint8Array(256 * 256 * 4).fill(200), 256])
    for (const [p, size] of pictures) {
      both('detect_all', (e) => e.call('detect_all', p, size, 0)); both('detect_live', (e) => e.call('detect_all', p, size, 1))
      both('detect_corner', (e) => e.call('detect_corner', p, size)); both('tile_size', (e) => e.call('tile_size', p, size))
      for (const n of [5, 7]) both('detect_big', (e) => e.call('detect_big', p, size, n))
    }
  },
  assemble() {
    const paint = { U: [230, 228, 215], R: [176, 34, 30], F: [40, 160, 74], D: [238, 214, 52], L: [236, 118, 34], B: [44, 90, 200] }
    for (let i = 0; i < 60 * scale; i++) for (const n of [3, 5, 7]) {
      if (n === 7 && i % 3) continue
      const s = mixed(n, turnsN(i % 5 ? 40 : int(6), n)), noise = pick([0, 8, 25, 50]), bytes = [], ups = 'BUUFUU', faces = [...'URFDLB']
      const up = []
      faces.forEach((f, k) => {
        const light = 0.6 + random() * 0.5, turn = int(4), side = [...s.slice(k * n * n, (k + 1) * n * n)]
        let at = side.map((_, j) => j)
        for (let t = 0; t < turn; t++) at = at.map((_, j) => at[(n - 1 - (j % n)) * n + Math.floor(j / n)])
        for (const j of at) for (const c of paint[side[j]]) bytes.push(Math.max(0, Math.min(255, Math.round(c * light + (random() - 0.5) * noise))))
        up.push(turn ? pick(faces) : ups[k])
      })
      const input = new Uint8Array([...bytes, ...enc.encode(up.join(''))])
      if (n === 3) both('assemble', (e) => e.call('assemble', input)); both('assemble_big' + n, (e) => e.call('assemble_big', input, n))
    }
  },
}
function search(n, moves) {
  const s = mixed(n, moves)
  if (!cmd('big_start', s)) return
  // Rust breaks ties between equally short routes by HashMap order. Accept
  // such a route only if it has the same length and really solves the cube.
  const flat = (r) => r.stages?.flatMap((t) => t.moves) ?? []
  const solves = (m) => { const end = JSON.parse(a.command('big_apply', s, m.join(' '))); return end !== null && [...'URFDLB'].every((_, k) => new Set(end.slice(k * n * n, (k + 1) * n * n)).size === 1) }
  const equal = (p, q) => p && q && p.more === q.more && p.progress === q.progress && flat(p).length === flat(q).length && flat(p).length > 0 && solves(flat(p)) && solves(flat(q))
  for (let step = 0; step < 5000; step++) { const r = both('big_step' + n, (e) => e.command('big_step', ''), equal); if (!r?.more) break }
}
function photo(path, size) {
  return new Uint8Array(execFileSync('ffmpeg', ['-v', 'error', '-i', fixtures + path, '-vf', `crop='min(iw,ih)':'min(iw,ih)',scale=${size}:${size}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 26 }))
}
// A cube of n×n stickers in random pose and light on a noisy background.
function drawing(size, n) {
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

for (const name of areaArg === 'all' ? Object.keys(areas) : areaArg.split(',')) areas[name]()
const sum = (l) => l.reduce((p, q) => p + q, 0)
console.log('what                 cases  answered  differ  text-only  ties  A ms total  B ms total')
for (const k of Object.keys(count)) console.log(k.padEnd(20), String(count[k]).padStart(5), String(found[k] ?? 0).padStart(9), String(bad[k] ?? 0).padStart(7), String(text[k] ?? 0).padStart(10), String(ties[k] ?? 0).padStart(5), a.time[k] ? sum(a.time[k]).toFixed(1).padStart(11) + sum(b.time[k]).toFixed(1).padStart(12) : '')
const wrong = sum(Object.values(bad))
console.log(wrong ? `${wrong} DIFFERENT` : 'ALL THE SAME')
process.exit(wrong ? 1 : 0)
