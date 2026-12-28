import type { Cue } from './lines'
import { bigPhoto, Camera, liveSize, photo, size } from './camera'
import { displayCorrection, hex, painted, scanPreview } from './palette'
import { faces, type Assembly, type Detection, type Engine, type RGB } from './engine'
import { centerOf, halfTurn, outline, ring, type Seen, type Tracker } from './tracker'
import { $, back, btn, colorName, grid, icon, mirrorTool, t, tool } from './ui'

const order = 'FRBLUD'
export type Prompt = {
  samples: Record<string, RGB[]>
  title: string
  hint: string
  cues: Cue[]
  target?: string
  centers: RGB[]
  uncertain?: string
  retaking?: boolean
  both?: string // the two sides asked for in one picture
  asked?: string // which of them to mark: any side next to this one may do
  advice?: (mirrored: boolean) => Advice // what to do with the sides in view
  several?: boolean // more than one cube fits: there is nothing to check yet
  loose?: string // sides that may be turned another way
}

type Advice = { text: string; edge?: [number, number][] } // `edge` leads to the side to show

// A color inside a sentence. German color names are nouns.
const paint = (f: string, start = false) => (start ? colorName(f) : t(colorName(f).toLowerCase(), colorName(f)))

// The colors fit more than one cube. Show the best shared edge, but
// recognize any useful pair the camera sees while the cube is turning.
export function pairPrompt(draft: Assembly, tracker: Tracker, centers: RGB[], retaking = false): Prompt {
  const { loose, seam: both } = draft
  const open = loose.length === 1 ? loose : ''
  const [a, b] = [...both].map((f) => paint(f))
  const hint = open ? t(
    `Show the side with the ${paint(open)} center together with any side next to it.`,
    `Zeig die Seite mit der Mitte in ${paint(open)} zusammen mit irgendeiner Seite daneben.`,
  ) : t(
    `Hold your cube like the small one, with the ${a} and ${b} centers in view.`,
    `Halte deinen Würfel wie den kleinen, mit den Mitten in ${a} und ${b} zur Kamera.`,
  )
  const samples = painted(draft.state, centers)
  return {
    samples, centers, both, loose, hint, advice, retaking,
    title: t('Show two sides at once', 'Zeig zwei Seiten zugleich'),
    target: both[0],
    cues: ['tilt'],
    asked: open || both,
    several: true,
    uncertain: '',
  }

  // Six sides are read, but some may be turned another way. Seeing one of
  // those next to any neighbor tells; seeing two settled sides doesn't.
  function advice(mirrored: boolean): Advice {
    const { seen, joined } = tracker
    const sides = seen.map((s) => s.face)
    const helps = (a: string, b: string) => ring[a].includes(b) && (loose.includes(a) || loose.includes(b))
    const list = (faces: Iterable<string>) => [...faces].map((f) => paint(f)).join(t(' and ', ' und '))
    if (sides.some((a) => sides.some((b) => helps(a, b))))
      return {
        text: joined
          ? t(`${paint(sides[0], true)} and ${list(sides.slice(1))}! Hold it there…`, `${list(sides)}! Halt ihn so…`)
          : t('Almost! Show both sides equally.', 'Fast! Zeig beide Seiten gleich gut.'),
      }
    if (open && sides.includes(open))
      return {
        text: t(
          `I see ${paint(open)}. Now tilt it until a side next to it shows too.`,
          `Ich sehe ${paint(open)}. Kipp ihn, bis auch eine Seite daneben zu sehen ist.`,
        ),
      }
    // The side to add: the other one asked for or, on a big cube, any that
    // helps. On a 3x3 another pair may leave one more picture to take.
    const need = (a: string) =>
      open ? (helps(a, open) ? open : '')
        : both.includes(a) ? both.replace(a, '')
        : draft.state.length > 54 ? ([...both, ...faces].find((b) => helps(a, b)) ?? '') : ''
    const near = seen.filter((s) => need(s.face))
    const from = open
      ? (near.find((s) => direction(s, open, mirrored)) ?? near[0])
      : (near.find((s) => both.includes(s.face)) ?? near[0])
    const wanted = open ? t(`${paint(open)} with a side next to it`, `${paint(open)} mit einer Seite daneben`) : list(both)
    if (!from)
      return {
        text: sides.length
          ? t(`That’s ${list(sides)}. Now show ${wanted}.`, `Das ist ${list(sides)}. Zeig jetzt ${wanted}.`)
          : t(`Now show ${wanted}.`, `Zeig jetzt ${wanted}.`),
      }
    const next = need(from.face)
    const pair = open ? t(`${paint(open)} too`, `auch ${paint(open)}`) : list([from.face, next])
    const { where = '', edge } = direction(from, next, mirrored) ?? {}
    return {
      edge,
      text:
        (sides.length > 1
          ? t(`That’s ${list(sides)}. Now show ${pair}.`, `Das ist ${list(sides)}. Zeig jetzt ${pair}.`)
          : t(`I see ${paint(from.face)}. Now tilt it until ${paint(next)} shows too.`, `Ich sehe ${paint(from.face)}. Kipp ihn, bis auch ${paint(next)} zu sehen ist.`)) +
        (where && ` ${t(`${paint(next, true)} is ${where}.`, `${paint(next)} ist ${where}.`)}`),
    }
  }
  // Where in the picture is the neighbor of a side whose turn is known?
  function direction({ face, d, turns }: Seen, next: string, mirrored: boolean) {
    // A side that looks the same upside down may be read either way.
    // On a retake only the requested side is aligned to the saved pictures.
    if (retaking || turns === undefined || loose.includes(face) || halfTurn(samples[face])) return
    const i = (ring[face].indexOf(next) + 8 - turns - draft.rotations[faces.indexOf(face)]) % 4
    const corners = outline(d.points, d.outer)
    const edge = [corners[i], corners[(i + 1) % 4]]
    const [x, y] = [0, 1].map((k) => (edge[0][k] + edge[1][k]) / 2 - corners.reduce((sum, p) => sum + p[k] / 4, 0))
    const [small, large] = [Math.abs(x), Math.abs(y)].sort((a, b) => a - b)
    const where =
      small > 0.6 * large
        ? t('at the marked edge', 'an der markierten Kante')
        : Math.abs(y) > Math.abs(x)
          ? y > 0 ? t('at the bottom', 'unten') : t('at the top', 'oben')
          : x > 0 !== mirrored ? t('on the right', 'rechts') : t('on the left', 'links')
    return { where, edge }
  }
}

// Owns only the live view. A language or camera change must not discard the
// observations that were already made by the tracker.
export class Scanner {
  camera: Camera
  private closed = false
  private readingPhotos = false
  photos = false // some sides may come from files, not from the camera
  private lastPrompt = ''
  private holdUntil = 0
  private lastSeen = performance.now()
  private lastFound = performance.now()
  private found = ''
  // Two sides at once: how long without, and is there another way out yet?
  private pairTimer?: number
  private stuck = false
  private lastPair = 0
  private both = false
  private advise?: Prompt['advice']
  private lastFace = ''
  private angle = 0
  // `big` is the size of a 5x5 or 7x7 cube; 0 scans a 3x3.
  constructor(
    engine: Engine,
    private speak: (cues: Cue[]) => void,
    receive: (d: Detection[], snapshot: boolean) => void,
    private big = 0,
  ) {
    const photos = t('Choose photos', 'Fotos auswählen')
    const side = big ? liveSize : size
    $('main').innerHTML = `<section class="work scan${big ? ' big-scan' : ''}">
      ${back('cancel')}<div class="split"><div class="camera-area">
        <div class="feed"><svg class="samples" viewBox="0 0 ${side} ${side}"></svg><div class="status"></div></div>
        <div class="row camera-tools">${tool('flip', t('Switch camera', 'Kamera wechseln'), 'SwitchCamera')}
          ${mirrorTool()}
          ${btn('take', t('Capture', 'Aufnehmen'), 'Camera')}
          <label class="tool" title="${photos}">${icon('ImagePlus')}<input id="photo" type="file" multiple accept="image/*" aria-label="${photos}"></label>
        </div><select hidden id="cameras" aria-label="${t('Choose camera', 'Kamera wählen')}"></select>
      </div>
      <div class="instructions"><div class="example"><div class="mini-view" aria-hidden="true"><div class="mini">
        ${[...order].map((face, i) => `<div class="panel" data-panel="${face}" style="transform:${i < 4 ? `rotateY(${i * 90}deg)` : `rotateX(${i === 4 ? 90 : -90}deg)`} translateZ(calc(var(--size)/2))"></div>`).join('')}
      </div></div><div id="prompt" aria-live="polite"></div></div>
      <div class="collection"></div>
      <div id="scan-help"></div>
      <small>${icon('LockKeyhole', 15)}${t('Photos stay on this device.', 'Fotos bleiben auf diesem Gerät.')}</small></div></div></section>`
    this.notice(t('Starting camera…', 'Kamera startet…'))
    this.camera = new Camera(
      (detections, snapshot) => {
        if (this.closed || this.readingPhotos) return
        // Reading the picture first lets the advice be about this one.
        if (detections.length) receive(detections, snapshot)
        if (this.closed) return
        this.overlay(detections)
        if (!detections.length && snapshot)
          this.notice(
            big ? this.advice() : t('Move closer and show a whole side.', 'Komm näher und zeig eine ganze Seite.'),
            2200,
          )
      },
      (devices, selected) => {
        const picker = $<HTMLSelectElement>('#cameras')
        picker.hidden = devices.length < 2
        picker.replaceChildren(
          ...devices.map(
            (d, i) =>
              new Option(
                d.label || `${t('Camera', 'Kamera')} ${i + 1}`,
                d.deviceId,
                false,
                d.deviceId === selected,
              ),
          ),
        )
        picker.onchange = () => this.camera.start(picker.value)
        this.notice(t('Looking for your cube…', 'Ich suche deinen Würfel…'))
      },
      () => {
        if (!this.closed)
          this.notice(
            t(
              'No camera. Allow access or choose photos below.',
              'Keine Kamera. Erlaube den Zugriff oder wähle unten Fotos aus.',
            ),
          )
      },
      undefined,
      false,
      big,
    )
    this.camera.attach($('.feed'), $('[data-action=mirror]'))
    void this.camera.start()
    $<HTMLInputElement>('#photo').onchange = async (e) => {
      const input = e.target as HTMLInputElement
      const files = Array.from(input.files ?? [])
      input.value = ''
      if (!files.length) return
      this.readingPhotos = this.photos = true
      let misses = 0
      for (const file of files) {
        let detections: Detection[] = []
        try {
          detections = big ? await bigPhoto(file, engine, big, this.camera.pair) : engine.detectAll(await photo(file))
        } catch {
          /* skip unreadable images */
        }
        if (this.closed) return
        if (detections.length) receive(detections, true)
        else misses++
        if (this.closed) return
      }
      this.readingPhotos = false
      if (misses)
        this.notice(
          t('I missed a photo. Try a closer view.', 'Ein Foto war unklar. Geh etwas näher ran.'),
          2400,
        )
    }
  }
  dispose() {
    clearTimeout(this.pairTimer)
    this.closed = true
    this.camera.dispose()
  }
  private notice(text: string, duration = 0) {
    $('.status').textContent = text
    this.holdUntil = performance.now() + duration
  }
  private pairHint() {
    return t('Move closer and show both sides equally.', 'Komm näher und zeig beide Seiten gleich gut.')
  }
  // Why is there no side of a big cube?
  private advice() {
    if (this.both) return this.pairHint()
    const cube = this.camera.zoom?.cube
    if (!cube) return t('Hold one side flat to the camera.', 'Halte eine Seite gerade vor die Kamera.')
    return cube === 'far'
      ? t('Move closer.', 'Komm näher.')
      : t('Show one whole side. Keep fingers off the colors.', 'Zeig eine ganze Seite. Lass die Farben frei.')
  }
  private overlay(detections: Detection[]) {
    const now = performance.now()
    if (detections.length) this.lastSeen = now
    if (detections.length > 1) this.lastPair = now
    const advice = detections.length ? this.advise?.(!!$('.feed').classList.contains('mirrored')) : undefined
    if (detections.length || now - this.lastSeen > 150)
      $('.samples').innerHTML = detections
        .map((d) => {
          const correct = displayCorrection(d.colors)
          const quad = outline(d.points, d.outer)
          // Dots shrink with the tiles: a diagonal spans n - 1 pitches.
          const last = d.points.length - 1
          const n = Math.sqrt(d.points.length)
          const r = Math.max(
            2,
            Math.min(7, (Math.hypot(d.points[0][0] - d.points[last][0], d.points[0][1] - d.points[last][1]) * 0.068) / (n - 1)),
          )
          return `<polygon points="${quad.map((p) => p.join(',')).join(' ')}"/>${d.points.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${hex(correct(d.colors[i]))}"/>`).join('')}`
        })
        .join('') + (advice?.edge ? `<polyline points="${advice.edge.map((p) => p.join(',')).join(' ')}"/>` : '')
    if (now < this.holdUntil) return
    // Long enough to read, even if a side is lost for a moment.
    if (this.both && now - this.lastPair > 5000) return this.notice(this.pairHint(), 700)
    if (advice) return advice.text === $('.status').textContent ? undefined : this.notice(advice.text, 700)
    this.notice(
      now - this.lastSeen > 3500
        ? this.big
          ? this.advice()
          : t('Move closer. Keep fingers off the colors.', 'Komm näher. Lass die Farben frei.')
        : !detections.length
          ? t('Show me the cube', 'Zeig mir den Würfel')
          : now - this.lastFound > 3500 && this.found.length < 6
            ? t('Show a new center color', 'Zeig eine neue Farbe in der Mitte')
            : t('Turn slowly…', 'Langsam drehen…'),
    )
  }
  // Turn the small cube the short way.
  private spin(tilt: number, angle: number) {
    this.angle = angle + 360 * Math.round((this.angle - angle) / 360)
    $('.mini').style.transform = `rotateX(${tilt}deg) rotateY(${-this.angle}deg)`
  }
  update({ samples, title, hint, cues, target, centers, uncertain = '', retaking, both = '', asked = '', advice, several, loose = '' }: Prompt) {
    this.advise = advice
    const pair = !!this.big && !!(both || (several && loose))
    this.both = !!this.big && !!both
    if (this.camera.pair !== pair) {
      this.camera.pair = pair
      if (this.camera.zoom) this.camera.zoom.look = {}
      this.lastPair = performance.now()
    }
    // Never ask for the same two sides forever, even if nothing is found.
    if (pair) this.pairTimer ??= window.setTimeout(() => {
      this.stuck = true
      if (this.camera.pair) this.offerReview()
    }, 12_000)
    const found = [...order].filter((f) => samples[f]).join('')
    const added = [...found].filter((f) => !this.found.includes(f))
    const face = target || added.at(-1) || this.lastFace[0] || 'F'
    if (added.length && !retaking && !uncertain) {
      this.notice(`✓ ${added.map(colorName).join(' + ')}!`, 1000)
      this.lastFound = performance.now()
    }
    this.found = found
    if (this.lastPrompt !== title + hint) {
      this.lastPrompt = title + hint
      $('#prompt').innerHTML = `<h2>${title}</h2><p>${hint}</p>`
      this.speak(cues)
    }
    $('#prompt').dataset.face = target ?? ''
    const preview = scanPreview(samples, centers)
    const tiles = [...order].map((f) => {
      const count = this.big ? this.big * this.big : 9
      const unread = '?'.repeat(centerOf(count))
      const s = samples[f]?.map(preview) ?? (centers.length === 6 ? `${unread}${f}${unread}` : '?'.repeat(count))
      const panel = $(`[data-panel=${f}]`)
      panel.innerHTML = grid(s)
      panel.classList.toggle('empty', !samples[f])
      panel.classList.toggle('loose', !!samples[f] && loose.includes(f))
      return `<button class="thumbnail ${samples[f] ? 'saved' : 'empty'} ${uncertain.includes(f) ? 'unsure' : ''} ${asked.includes(f) ? 'asked' : ''}" data-side="${f}" ${samples[f] && !retaking ? `data-action="forget-${f}" aria-label="${t('Scan again', 'Neu scannen')}: ${colorName(f)}"` : 'disabled'}>${grid(s)}${samples[f] && !(both && loose.includes(f)) ? icon(uncertain.includes(f) ? 'RotateCcw' : 'Check', 16) : ''}</button>`
    })
    $('.mini-view').classList.toggle('both', !!both)
    if (both && this.lastFace !== both) {
      this.lastFace = both
      // The edge between the two sides points at the viewer.
      const spins = [...both].map((f) => order.indexOf(f)).filter((i) => i < 4)
      const next = spins.includes(0) && spins.includes(3) ? 3 : Math.min(...spins)
      this.spin(both.includes('U') ? -45 : both.includes('D') ? 45 : 0, next * 90 + (spins.length > 1 ? 45 : 0))
    } else if (!both && this.lastFace !== face) {
      this.lastFace = face
      const spin = order.indexOf(face)
      this.spin(face === 'U' ? -90 : face === 'D' ? 90 : 0, (spin < 4 ? spin : 0) * 90)
    }
    const collection = $('.collection')
    collection.dataset.count = String(found.length)
    const count = uncertain
      ? t('Still scanning…', 'Ich scanne weiter…')
      : t(`${found.length} of 6 sides`, `${found.length} von 6 Seiten`)
    collection.innerHTML = `<div class="row">${tiles.join('')}</div><small>${count}</small>`
    $('#scan-help').innerHTML = retaking
      ? ''
      : uncertain && !several
        ? btn('review-scan', t('Check colors', 'Farben prüfen'), 'Palette')
        : btn('switch-manual', t('Enter colors instead', 'Farben selbst wählen'), 'Palette', 'link')
    if (pair && this.stuck) this.offerReview()
  }
  // One of the cubes that fit, with the sides that may be turned marked.
  private offerReview() {
    $('#scan-help').insertAdjacentHTML('afterbegin',
      btn('review-rotation', t('Check a possible match', 'Eine Möglichkeit prüfen'), 'RotateCcw'))
  }
}
