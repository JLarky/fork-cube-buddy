// npm run wasm && node tests/rotation.mjs [--verbose]
// Import runRotation({ poses: [{yaw: -45, pitch: 10, roll: 5, size: 210, x: 15, y: -8}] })
// for custom sequences. Angles in degrees (yaw first), front-on width and offsets in px.
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'

export function sweep(steps = 8) {
  // Four lateral turns, then rock from front to top to bottom and back. The
  // oblique return includes three-face views and a roll past the 45° boundary.
  return Array.from({ length: 8 * steps + 1 }, (_, i) => {
    const t = i / steps
    const a = 90 * t - 5 * Math.sin(2 * Math.PI * t)
    const rock = t < 5 ? a - 360 : t < 7 ? 540 - a : a - 720
    return {
      yaw: t <= 4 ? -a : 45 * Math.sin((t - 4) * 2.4),
      pitch: t <= 4 ? 12 * Math.sin((3 * Math.PI * t) / 4) : rock,
      roll: 14 * Math.sin(2.1 * t) + 58 * Math.exp(-((t - 6.4) ** 2)),
      size: 206 + 29 * Math.sin(1.7 * t) + 16 * Math.cos(3.1 * t),
      x: 23 * Math.sin(2.7 * t),
      y: 17 * Math.cos(3.3 * t),
      blur: 1.05 + 0.4 * Math.sin(4 * t),
    }
  })
}

// Pass directly to page.evaluate to use the frames in other browser tests.
// window.renderRotation(pose, frameIndex) returns { frame: ImageData, truth }.
export async function setupRotation({
  scramble = "R U2 L F' D2 R' B2 U F L2 D B' R2 U' L D2 F2",
  seed = 42,
} = {}) {
  const { Cube } = await import('/src/cube.ts')
  const { createEngine, solved, faces, side } = await import('/src/engine.ts')
  const engine = await createEngine()
  let state = engine.apply(solved, scramble)
  // Detached so resize/RAF don't interfere. Let Cube populate its own instance
  // matrices and sticker paints, then control its Three camera and pivot directly.
  const cube = new Cube(document.createElement('div'))
  const { renderer, camera, pivot } = cube
  renderer.setSize(360, 360, false)
  window.setRotationState = (next) => {
    state = next
    cube.show(state)
    cube.draw(0)
    camera.clearViewOffset()
    camera.fov = 24
    camera.updateProjectionMatrix()
  }
  window.setRotationState(state)
  const focal = 180 / Math.tan((camera.fov * Math.PI) / 360)
  const vector = (x, y, z) => pivot.position.clone().set(x, y, z)
  const normals = [vector(0, 1, 0), vector(1, 0, 0), vector(0, 0, 1)]
  normals.push(...normals.map((n) => n.clone().negate()))
  function project(p) {
    p.applyMatrix4(pivot.matrixWorld).project(camera)
    return [(1 + p.x) * 180, (1 - p.y) * 180]
  }
  function label(face, i) {
    const out = normals[i]
    const up = face === 'U' ? normals[5] : face === 'D' ? normals[2] : normals[0]
    const right = up.clone().cross(out)
    const center = out.clone().multiplyScalar(1.4945)
    const ray = camera.position.clone().sub(center.clone().applyMatrix4(pivot.matrixWorld)).normalize()
    const cos = ray.dot(out.clone().applyQuaternion(pivot.quaternion))
    const at = (u, v) => project(center.clone().addScaledVector(right, u).addScaledVector(up, v))
    const points = Array.from({ length: 9 }, (_, j) => at((j % 3) - 1, 1 - Math.floor(j / 3)))
    const corners = [at(-1.5, 1.5), at(1.5, 1.5), at(1.5, -1.5), at(-1.5, -1.5)]
    const clear = cos >= 0.35 && points.flat().every((p) => p >= 5 && p <= 355)
    return { face, colors: side(state, face), center: points[4], points, corners, cos, clear }
  }

  function layer(size = 360) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    return canvas.getContext('2d', { willReadFrequently: true })
  }
  // A desk with defocused competing grid lines, highlights and strong colors.
  const desk = layer(420),
    scene = layer(380),
    sensor = layer()
  const wood = desk.createLinearGradient(0, 0, 290, 420)
  wood.addColorStop(0, '#e1c59a')
  wood.addColorStop(1, '#945639')
  desk.fillStyle = wood
  desk.fillRect(0, 0, 420, 420)
  desk.save()
  desk.translate(160, 10)
  desk.rotate(-0.19)
  desk.fillStyle = '#aaa9a5'
  desk.fillRect(0, -70, 350, 205)
  for (let j = -2; j < 4; j++)
    for (let i = 0; i < 10; i++) {
      const x = 9 + i * 31 + (j % 2) * 5
      desk.fillStyle = '#252633'
      desk.beginPath()
      desk.roundRect(x, j * 31, 28, 27, 4)
      desk.fill()
      desk.fillStyle = '#ccc'
      desk.fillRect(x + 10, j * 31 + 8, 6, 8)
    }
  desk.restore()
  desk.save()
  desk.translate(61, 190)
  desk.rotate(0.35)
  desk.fillStyle = '#f6f1db'
  desk.fillRect(-60, 0, 200, 300)
  desk.fillStyle = '#7094b0'
  for (let y = 24; y < 270; y += 14) desk.fillRect(-55, y, 190, 1)
  desk.fillStyle = '#ec4a1f'
  desk.fillRect(-8, -15, 13, 206)
  desk.restore()
  for (const [radius, color] of [
    [61, '#7b513d'],
    [55, '#fcf2df'],
    [48, '#673726'],
    [42, '#321e1c'],
  ]) {
    desk.fillStyle = color
    desk.beginPath()
    desk.arc(65, 75, radius, 0, Math.PI * 2)
    desk.fill()
  }
  const bg = layer(420)
  bg.filter = 'blur(2.5px)'
  bg.drawImage(desk.canvas, 0, 0)

  // Place the hands against the projected silhouette, not the bounding box.
  function grip(truth, sign, y, behind) {
    const xs = []
    for (const { corners } of truth)
      corners.forEach(([x0, y0], i) => {
        const [x1, y1] = corners[(i + 1) % 4]
        if (y0 < y !== y1 < y) xs.push(sign * (x0 + ((x1 - x0) * (y - y0)) / (y1 - y0)))
      })
    if (!xs.length) return
    scene.save()
    scene.translate(sign * Math.max(...xs), y)
    scene.scale(sign, 1)
    if (behind) {
      const palm = scene.createRadialGradient(40, 100, 8, 40, 100, 125)
      palm.addColorStop(0, '#d38865')
      palm.addColorStop(1, '#713329')
      scene.fillStyle = palm
      scene.beginPath()
      scene.moveTo(-44, 60)
      scene.bezierCurveTo(-40, -110, 50, -72, 76, 80)
      scene.lineTo(140, 250)
      scene.lineTo(5, 250)
      scene.fill()
      scene.restore()
      return
    }
    scene.rotate(-0.18)
    const skin = scene.createLinearGradient(-8, 0, 49, 0)
    skin.addColorStop(0, '#944e37')
    skin.addColorStop(0.45, '#e9a47e')
    skin.addColorStop(1, '#af6148')
    scene.fillStyle = skin
    scene.beginPath()
    scene.moveTo(-6, 8)
    scene.bezierCurveTo(-9, -34, 33, -29, 42, 3)
    scene.bezierCurveTo(49, 31, 36, 57, 57, 101)
    scene.bezierCurveTo(80, 147, 54, 206, 64, 250)
    scene.lineTo(-14, 250)
    scene.bezierCurveTo(4, 147, -5, 111, -3, 84)
    scene.closePath()
    scene.fill()
    scene.fillStyle = '#efb9a2'
    scene.beginPath()
    scene.roundRect(-4, -15, 27, 38, 12)
    scene.fill()
    scene.restore()
  }

  window.renderRotation = (
    { yaw = 0, pitch = 0, roll = 0, x = 0, y = 0, size = 215, blur = 1, hands = true },
    index = 0,
  ) => {
    camera.position.z = 1.4945 + (3 * focal) / size
    const scale = camera.position.z / focal
    pivot.position.set(x * scale, -y * scale, 0)
    const rad = Math.PI / 180
    pivot.rotation.set(pitch * rad, yaw * rad, roll * rad, 'ZXY')
    renderer.render(cube.scene, camera)
    const truth = [...faces]
      .map(label)
      .filter((f) => f.cos > 0)
      .sort((a, b) => b.cos - a.cos)
    scene.clearRect(0, 0, 380, 380)
    scene.drawImage(bg.canvas, -20 + 8 * Math.sin(x / 24), -20 + 8 * Math.sin(y / 24))
    scene.save()
    scene.translate(10, 10)
    for (const behind of [true, false]) {
      if (!behind) scene.drawImage(cube.canvas, 0, 0)
      if (hands) {
        grip(truth, -1, 180 + y + size * 0.12, behind)
        grip(truth, 1, 180 + y + size * 0.23, behind)
      }
    }
    scene.restore()
    sensor.clearRect(0, 0, 360, 360)
    sensor.filter = `blur(${blur}px)`
    sensor.drawImage(scene.canvas, -10, -10)
    const frame = sensor.getImageData(0, 0, 360, 360)
    const pixels = frame.data
    const gain = 0.92 + 0.11 * Math.sin(index * 0.22)
    let random = seed + index
    for (let i = 0; i < pixels.length; i += 4) {
      random = (Math.imul(random, 1664525) + 1013904223) | 0
      const noise = (random >> 24) / 20
      pixels[i] = pixels[i] * gain * 1.04 + noise
      pixels[i + 1] = pixels[i + 1] * gain + noise
      pixels[i + 2] = pixels[i + 2] * gain * 0.96 + noise
    }
    return { frame, truth }
  }
  // Prime Chrome's canvas readback path before handing out repeatable pixels.
  window.renderRotation({})
  window.rotationEngine = engine
}

async function measure({ poses, montage }) {
  const engine = window.rotationEngine
  const detect = engine.detectAll
  const warm = window.renderRotation(poses[0]).frame
  for (let i = 0; i < 4; i++) detect(warm)
  const sheet = document.createElement('canvas')
  sheet.width = 8 * 180
  sheet.height = montage ? Math.ceil(poses.length / 8) * 180 : 1
  const ctx = sheet.getContext('2d')
  const tile = document.createElement('canvas')
  tile.width = tile.height = 360
  const pen = tile.getContext('2d')
  const distance = ([x, y], [u, v]) => Math.hypot(x - u, y - v)
  const frames = poses.map((pose, index) => {
    const { frame, truth } = window.renderRotation(pose, index)
    const start = performance.now()
    const detections = detect(frame)
    const ms = performance.now() - start
    // Permit quarter turns, not reflections. Require all nine samples within
    // a fraction of a cell. A correct grazing face is a bonus, not a false hit.
    for (const [detection, d] of detections.entries()) {
      for (const f of truth) {
        if (f.match) continue
        const pitch = Math.min(distance(f.center, f.points[1]), distance(f.center, f.points[3]))
        let points = d.points
        for (let turn = 0; turn < 4; turn++) {
          const worst = Math.max(...points.map((p, i) => distance(p, f.points[i])))
          if (worst < Math.max(5, 0.32 * pitch)) {
            f.match = { detection, turn, worst, centerError: distance(points[4], f.center) }
            break
          }
          points = [6, 3, 0, 7, 4, 1, 8, 5, 2].map((i) => points[i])
        }
        if (f.match) break
      }
    }
    if (montage) {
      pen.putImageData(frame, 0, 0)
      for (const d of detections)
        for (const [x, y] of d.points) {
          pen.fillStyle = '#131625'
          pen.fillRect(x - 5, y - 5, 10, 10)
          pen.fillStyle = '#0ff'
          pen.fillRect(x - 3, y - 3, 6, 6)
        }
      pen.font = 'bold 22px monospace'
      pen.lineWidth = 4
      pen.strokeText(index, 9, 26)
      pen.fillStyle = 'white'
      pen.fillText(index, 9, 26)
      for (const {
        face,
        center: [x, y],
        clear,
        match,
      } of truth) {
        pen.fillStyle = match ? '#68ff88' : clear ? '#ff6060' : '#bbb'
        pen.strokeText(face, x + 7, y - 7)
        pen.fillText(face, x + 7, y - 7)
      }
      ctx.drawImage(tile, (index % 8) * 180, Math.floor(index / 8) * 180, 180, 180)
    }
    return { index, pose, truth, detections, ms }
  })
  return { frames, method: 'detectAll', png: montage && sheet.toDataURL() }
}

export async function runRotation({ poses = sweep(), montage = false, ...options } = {}) {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  let browser
  try {
    await server.listen()
    browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL || 'chrome',
      args: ['--enable-unsafe-swiftshader'],
    })
    const page = await browser.newPage()
    await page.route('**/__rotation', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    )
    await page.goto(server.resolvedUrls.local[0] + '__rotation')
    await page.evaluate(setupRotation, options)
    const { frames, method, png } = await page.evaluate(measure, { poses, montage })
    if (png) await writeFile('/tmp/rotation.png', Buffer.from(png.split(',')[1], 'base64'))
    return { frames, method }
  } finally {
    await browser?.close()
    await server.close()
  }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const { frames, method } = await runRotation({ montage: true })
  const visible = frames.flatMap((f) => f.truth)
  const clear = visible.filter((f) => f.clear)
  const multi = frames.filter((f) => f.truth.filter((t) => t.clear).length >= 2)
  const count = frames.reduce((n, f) => n + f.detections.length, 0)
  const times = frames.map((f) => f.ms).sort((a, b) => a - b)
  const pct = (p) => times[Math.floor(times.length * p)].toFixed(2)
  console.log(`${method}: ${frames.length} frames, p50 ${pct(0.5)} ms, p95 ${pct(0.95)} ms`)
  const hits = visible.filter((f) => f.match)
  const complete = multi.filter((f) => f.truth.every((t) => !t.clear || t.match))
  console.log(
    `clear faces: ${clear.filter((f) => f.match).length}/${clear.length}; complete multi-face views: ${complete.length}/${multi.length}; correct detections: ${hits.length}/${count}`,
  )
  if (hits.length) {
    const error = hits.reduce((sum, f) => sum + f.match.centerError, 0) / hits.length
    console.log(`mean matched center error: ${error.toFixed(2)} px`)
  }
  if (process.argv.includes('--verbose'))
    for (const { index, truth, detections } of frames) {
      console.log(
        index,
        truth.map((f) => `${f.face}:${f.cos.toFixed(2)}${f.match ? '+' : f.clear ? '-' : '?'}`).join(' '),
        `${detections.length} detected`,
      )
    }
  console.log('/tmp/rotation.png (cyan samples; green hit, red miss, gray grazing)')
}
