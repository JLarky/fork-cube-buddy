import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { centers, lastTwo } = await load('learn/centers')
const { centerWords, findWords } = await load('learn/center-words')
const { randomTurns } = await load('shuffle')
const { turnBig, inverseOf } = await load('big-moves')

const faces = 'URFDLB'
const solved = [...faces].map(f => f.repeat(25)).join('')
const inner = [6, 7, 8, 11, 12, 13, 16, 17, 18]
const center = (state, f) => inner.map(s => state[f * 25 + s]).join('')
// Colors of the finished centers.
const whole = state => [...faces].map((_, f) => center(state, f)).filter(c => new Set(c).size === 1).map(c => c[0])
const rows = [[6, 7, 8], [11, 12, 13], [16, 17, 18], [6, 11, 16], [7, 12, 17], [8, 13, 18]]
const lines = (state, color) => Math.max(...[rows.slice(0, 3), rows.slice(3)].map(set =>
  set.filter(row => row.every(s => state[s] === color)).length))
const numbers = Array.from({ length: 150 }, (_, j) => String.fromCharCode(j)).join('')
const layers = move => move.replace(/['2]$/, '')
const depth = move => move[0] === 'U' ? move[1] === 'w' ? 2 : 1 : Number(move[0])
const back = grip => grip.split(' ').reverse().map(inverseOf).join(' ')
// Slots in a row beside the middle one, upright in front.
const upright = [[56, 61, 66], [58, 63, 68]]
const generator = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647

// Every promise the lesson makes, for one cube.
// On a nearly solved cube, a turn may finish another center by chance: only the
// ones that were done before this center (`strict`: ever) have to stay whole.
function check(start, name, strict = false) {
  const plan = centers(start, 5)
  const { moves, states, steps, white, result } = plan
  assert.equal(steps.length, moves.length)
  assert.equal(states.length, moves.length + 1)
  let done = whole(states[0])
  const order = []
  let undone = 0, awry = 0
  let turned = true // the first screen turns the whole cube
  for (let i = 0; i < moves.length; i++) {
    const at = `${name}, step ${i} ${moves[i]}`, step = steps[i]
    const before = states[i], after = states[i + 1]
    if (step.goal === 'find') {
      // Look before every line: all of its pieces, and nothing else.
      assert.ok(steps[i + 1].first, at + ' stopped inside a trick')
      if (step.lastRound) {
        assert.ok(step.lastRound > step.part)
        assert.match(findWords(plan, i, step).title, new RegExp(step.part + '–' + step.lastRound))
      }
      assert.equal(moves[i], '')
      assert.equal(after, before)
      assert.ok(step.focus.length && step.focus.every(s => before[s] === step.center), at)
      if (!step.partner) {
        // The line through the middle needs two. It's first, unless another is there already.
        const two = step.focus.length === 2
        assert.ok(two ? step.part < 3 : step.focus.length === 3 && step.part > 1, at)
      }
      assert.notEqual(steps[i + 1].goal, 'find')
      continue
    }
    assert.equal(after, turnBig(before, ...moves[i].split(' ')), at)
    if (!step.partner && step.goal !== 'grip' && steps[i + 1]?.center === step.center) {
      assert.ok(steps[i + 1].part <= (step.through ?? step.part) + 1, at)
    }
    if (step.through) {
      assert.ok(step.through > step.part)
      if (step.finished) assert.ok(lines(after, step.center) >= step.through, at)
      assert.match(centerWords(plan, i, step), /lines 1 and 2|remaining lines/i)
    }
    if (step.goal === 'grip') {
      assert.ok(!turned, at + ' two whole-cube turns in a row')
      turned = true
      assert.ok(moves[i].split(' ').every(m => 'xyz'.includes(m[0])))
      assert.equal(after[12], step.center)
      if (i > 1 && moves[i] === back(moves[i - 2])) undone++
      if (step.turn) assert.match(moves[i], /^y/)
      else order.push(step.center + (step.partner ?? ''))
      if (strict || !step.turn) done = whole(after)
      continue
    }
    turned = false
    if (!order.length) order.push(step.center)
    // The bottom stays in the hand, and nothing turns at the back.
    assert.match(moves[i], step.slide ? /^([34]?Uw|U)['2]?$/ : /^(3?[RL]w|[34]?Uw|[RLUF])['2]?$/, at)
    assert.doesNotMatch(moves[i], /D|B|Fw|^\d[A-Z](?!w)/, at)
    if (step.slide === 1) {
      // Over and back, with the top as it was. Only pieces that move are marked.
      assert.equal(steps[i + 1].slide, 2, at)
      assert.equal(steps[i + 1].goal, step.goal)
      const [over, home] = moves.slice(i, i + 2).map(m => turnBig(numbers, m))
      assert.equal(turnBig(turnBig(numbers, moves[i]), moves[i + 1]).slice(0, 25), numbers.slice(0, 25), at)
      assert.ok(over !== numbers && home !== numbers)
      assert.ok(depth(moves[i]) > depth(moves[i + 1]), at)
      const net = turnBig(numbers, moves[i], moves[i + 1])
      assert.ok(step.focus.every(s => net[s] !== numbers[s]), at + ' marks a piece that stays')
    }
    assert.ok(step.focus.length && step.focus.every(s => before[s] === step.center), at)
    if (step.first) assert.equal(before[12], step.center)
    // Whenever nothing is in the air, everything finished is whole again.
    // Turns of the same layers are one turn, with nothing left to join.
    const next = steps[i + 1]?.goal === 'find' ? i + 2 : i + 1
    if (next < moves.length && !/^[xyz]/.test(moves[next])) assert.notEqual(layers(moves[next]), layers(moves[i]), at + ' and ' + moves[next])
    if (step.goal === 'switch') assert.ok(step.joins, at)
    const last = next === moves.length || steps[next].first || steps[next].goal === 'grip'
    if (last) {
      const now = whole(after)
      assert.ok(done.every(c => now.includes(c)), at)
      if (!step.partner) {
        // The lines of this center made so far, too.
        assert.ok(lines(after, step.center) >= step.part - (step.finished ? 0 : 1), at + ' broke a line')
      }
      if (strict) done = now
    } else assert.notEqual(step.goal, 'back', at)
    if (step.goal === 'over') assert.equal(steps[i + 1].goal, 'turn', at)
    // Unless the way back and the next turn cancelled each other out.
    if (step.goal === 'turn' && step.story) assert.ok(['back', 'switch'].includes(steps[next].goal), at)
    // Lines beside the middle one are built in front, and go up as a whole.
    // (Joined tricks may do so at any of their turns.)
    if (step.finished && !step.partner && step.part > 1 && step.focus.length === 3 && (step.goal !== 'back' || steps[i - 2]?.goal === 'over' && steps[i - 2].part === step.part)) {
      const start = step.goal === 'back' ? moves[i - 1][0] === 'F' ? i : i - 2 : i
      const line = { L: upright[0], R: upright[1] }[moves[start].replace(/^3/, '')[0]]
      // If it happens to be at the bottom or the back, one turn gets it from there.
      const at = s => states[start][s] === step.center
      const ready = line?.every(at) || (step.goal !== 'back' && (moves[start].endsWith('2')
        ? line?.every(s => at(s + 25)) : (line === upright[1] ? [131, 136, 141] : [133, 138, 143]).every(at)))
      if (!ready) awry++
    }
    if (step.goal === 'turn' && (step.story === 'stay' || step.story === 'go')) {
      const labels = Array.from({ length: 150 }, (_, j) => String.fromCharCode(j)).join('')
      const inverse = m => m.endsWith('2') ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'"
      const destination = (...ms) => [...turnBig(labels, ...ms.slice().reverse().map(inverse))].map(c => c.charCodeAt(0))
      const current = destination(moves[i])
      const returning = destination(moves[next])
      assert.ok(step.focus.every(s => (returning[current[s]] === current[s]) === (step.story === 'stay')), at + ' incorrect story')
    }
  }
  assert.equal(whole(result).length, 6, name)
  assert.deepEqual([...faces].map((_, f) => result[f * 25 + 12]).join(''), faces)
  if (strict) assert.equal(awry, 0, name + ' lifts a line that was not in front')
  return { ...plan, order, undone }
}

const stats = list => {
  const a = list.slice().sort((x, y) => x - y)
  return `mean ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)}, p95 ${a[Math.ceil(a.length * .95) - 1]}, max ${a.at(-1)}`
}

test('all six centers on 1,000 random cubes', t => {
  const random = generator(73)
  const found = {}
  let spins = 0, changes = 0, doubles = 0, combined = 0, broken = [0, 0]
  const side = move => move?.match(/[LR]/)?.[0]
  const add = (name, value) => (found[name] ??= []).push(value)
  for (let k = 0; k < 1000; k++) {
    const { moves, steps, states, white, order, undone } = check(turnBig(solved, ...randomTurns(5, 60, random)), 'cube ' + k, true)
    let previous, color, most, rotations
    for (const [i, step] of steps.entries()) {
      if (step.through) doubles++
      if (step.lastRound) combined++
      if (step.partner) continue
      const count = state => lines(state.slice([...faces].findIndex((_, f) => state[f * 25 + 12] === step.center) * 25), step.center)
      if (color !== step.center) [color, most, rotations] = [step.center, count(states[i]), 0]
      const next = steps[i + 1]
      if (!next || next.first) {
        const made = count(states[i + 1])
        if (made < most) broken['UD'.includes(color) ? 0 : 1]++
        most = made
      }
      if ('UD'.includes(step.center)) continue
      if (step.turn) {
        spins++
        assert.ok(++rotations <= 1, 'repeated whole-cube turn on cube ' + k)
      }
      if (!moves[i]) continue
      if (side(previous) && side(moves[i]) && side(previous) !== side(moves[i])) changes++
      previous = moves[i]
    }
    // White and yellow, two sides, and then two neighbors.
    assert.deepEqual(order.slice(0, 2), ['U', 'D'])
    assert.equal(order.length, 5)
    assert.equal(order[4].length, 2)
    assert.notEqual(Math.abs(faces.indexOf(order[4][0]) - faces.indexOf(order[4][1])), 3)
    assert.equal(white, steps.findIndex(s => s.center === 'D'))
    const grips = steps.filter(s => s.goal === 'grip').length, finds = steps.filter(s => s.goal === 'find').length
    add('all turns', moves.length - grips - finds)
    add('front turns', moves.filter(m => m[0] === 'F').length)
    add('whole-cube turns undone after one turn', undone)
    add('left turns', moves.filter(m => /^\d?L/.test(m)).length)
    add('slides', steps.filter(s => s.slide === 1).length)
    add('tricks', steps.filter(s => s.goal === 'over').length)
    add('kinds of turns', new Set(moves.filter((m, i) => !['grip', 'find'].includes(steps[i].goal)).map(m => m.replace(/['2]+$/, ''))).size)
    add('screens', moves.length + 2)
    add('whole-cube turns after the first hold', grips)
    add('rounds for the last two', steps.at(-1).parts)
  }
  t.diagnostic(`Later centers: ${spins} extra grips, ${changes} hand changes. ${broken} finished lines broken.`)
  assert.ok(spins < 200 && changes < 850)
  assert.ok(doubles && combined)
  for (const [name, list] of Object.entries(found)) t.diagnostic(`${name}: ${stats(list)}`)
  assert.ok(found['all turns'].reduce((a, b) => a + b) / 1000 < 67)
  assert.ok(Math.max(...found['all turns']) < 90)
  assert.ok(found['left turns'].reduce((a, b) => a + b) / 1000 < 5)
  assert.ok(found['whole-cube turns undone after one turn'].reduce((a, b) => a + b) <= 5)
})

test('cubes with some centers already done', () => {
  const random = generator(5)
  assert.deepEqual(centers(solved, 5).moves, [])
  for (let k = 0; k < 300; k++) check(turnBig(solved, ...randomTurns(5, 1 + k % 8, random)), 'near ' + k)
  // Only two opposite sides are left, or three with two of them opposite.
  for (const mix of [['Rw2', 'U', 'Rw2'], ['Rw2', 'U', 'Rw2', 'Fw2', 'U', 'Fw2'], ['Rw2', 'F', 'Rw2'], ['Uw2', 'R', 'Uw2', 'Fw2', 'R', 'Fw2'], ['Rw', 'U', "Rw'", 'Lw2', 'U', 'Lw2']])
    for (const grip of [[], ['x'], ['y'], ['z']]) check(turnBig(solved, ...grip, ...mix, ...grip.map(m => m + "'")), mix + grip)
})

test('all 4,900 cases of the last two centers', t => {
  const edges = [7, 11, 13, 17, 57, 61, 63, 67], corners = [6, 8, 16, 18, 56, 58, 66, 68]
  const four = list => {
    const sets = []
    for (let bits = 0; bits < 256; bits++) {
      const set = list.filter((_, i) => bits >> i & 1)
      if (set.length === 4) sets.push(set)
    }
    return sets
  }
  const rounds = [], turns = [], twoAndOne = []
  for (const a of four(edges)) for (const b of four(corners)) {
    const tiles = [...solved]
    for (const s of [...edges, ...corners]) tiles[s] = 'F'
    for (const s of [...a, ...b]) tiles[s] = 'U'
    let state = tiles.join('')
    const path = lastTwo(state)
    for (const { moves } of path) {
      state = turnBig(state, ...moves)
      assert.equal(whole(state).filter(c => !'UF'.includes(c)).length, 4)
    }
    assert.equal(whole(state).length, 6)
    const count = path.filter(r => r.moves.length > 1).length
    rounds.push(count)
    turns.push(path.flatMap(r => r.moves).length)
    if (a.filter(s => s > 24).length === 1 && b.filter(s => s > 24).length === 1) twoAndOne.push(count)
  }
  assert.equal(rounds.length, 4900)
  assert.ok(Math.max(...rounds) <= 4)
  t.diagnostic(`rounds: ${stats(rounds)}; turns: ${stats(turns)}; one edge and one corner piece wrong: ${stats(twoAndOne)}`)

  // The owner's way for two and one, held with the second side in front.
  const wrong = turnBig(solved, 'Lw\'', 'U2', 'Lw', 'U', 'Lw\'', 'U2', 'Lw')
  assert.equal(lastTwo(wrong).filter(r => r.moves.length > 1).length, 2)
})

// Real cubes, held with yellow on top and green or orange in front. The owner
// turned the first two like this without being asked.
test('lines of yellow the way a person makes them', () => {
  const line = (state, part) => {
    const { moves, steps, states } = centers(state, 5)
    const own = steps.map((s, i) => i).filter(i => moves[i] && steps[i].center === 'D' && steps[i].part === part && steps[i].goal !== 'grip')
    return { moves: own.map(i => moves[i]).join(' '), after: states[own.at(-1) + 1] }
  }
  const last = line('RDBLUFDDDLBDDLFBDDFDLLURBUBUUFRLFRDFBLFDFRFRFBRLFRFDBBLFDDBDRLFLRBLRLUUBDFDBURLLUUUUUDUUUFLUUURFDLBDDLLLDDFRBRLLRFUFBBLRUBFRRRURFFBRBBRBRBBDUFRFDBUULL', 3)
  assert.equal(last.moves, "Rw' F Rw")
  assert.deepEqual(whole(last.after).sort(), ['D', 'U'])
  const second = line('DLRLBLDLFRBDDDUBLLDLUBFDURDBBLRLFRDLBLFDFRFRFBRLFRBUUFFUDDBDRLFDBBDRLUDFDFDLRRLLUUUUUDUUUFLUUURFDLBDFURRRDFRBLLLRFFFBBLDUBFRFUBUFRBRBBRBRBBDUFRFDBUULL', 2)
  assert.equal(second.moves, "U Rw' F Rw")
  // From another cube: at most the ten turns we found by hand.
  const other = line('BFBFBFDDDLUDDDLBLLBUUBLRRDFFBDFRFBUBLLRRLBBFBLRRBUBDDUFDDFDDRRFBDFFBLDFLBDDLUURFDUUUUUUUUBBUUUULLRUFDLLLRLBFFBFLRRULLLFDURFRULRLRRFLBRDFRBFDRRDRURBDFB', 3)
  assert.ok(other.moves.split(' ').length <= 10, other.moves)
  assert.deepEqual(whole(other.after).sort(), ['D', 'U'])
})

// From another cube: a line at the bottom took two quarter turns, on two screens.
test('two quarter turns of the same layers are a half turn', () => {
  const { moves, steps } = centers('BFDUFLFBRDDFULDUDLBRBRLLFLBLFDLUFDBULRRRDUUFRUDRLUUUFDUUFBDUBLFFBULBRLLLUDFFBLBRUBRUBBRDFURUUBFBBFRRLFFFLFLDRLRULRLDRDFBRBRRDRFBDDUBBLRFDBDDFDULRBDULD', 5)
  const last = steps.findIndex(s => s.center === 'U' && s.part === 3 && s.finished)
  assert.equal(moves[last], 'Rw2')
  assert.equal(steps[last].goal, 'lift')
})

// Someone showed on this cube how they like to build a bar: slide the gap shut, so
// it stands upright in front on the right, and lift it with the right hand.
test('builds a white bar with a top slide instead of the left hand', () => {
  const { moves, white } = centers('RDFRFLDLRUDRUBURBULRDLBLBUDRFRDLDFBUFRLDFDLBDDURBFRUUFLBUBUFDDFFFUFBRLFDFFFRRRULFRDURLRDFBRDLRDDULFUUDRBBLLBBLLULRFUBFURLFBDDUBLBBULDDBBRBUDLFUFBLRULB', 5)
  const turns = moves.slice(0, white).filter(Boolean)
  assert.equal(turns.slice(0, 8).join(' '), "3Uw' U' Rw R 3Uw Uw U' Rw")
  assert.ok(turns.every(m => !/L/.test(m)), turns.join(' '))
})
