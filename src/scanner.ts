import type { Cue } from './lines'
import { bigPhoto, Camera, liveSize, photo, size } from './camera'
import { displayCorrection, hex, scanPreview } from './palette'
import { type Detection, type Engine, type RGB } from './engine'
import { centerOf, outline } from './tracker'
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

export type Advice = { text: string; edge?: [number, number][] } // `edge` leads to the side to show

// Owns only the live view. A language or camera change must not discard the
// observations that were already made by the tracker.
export class Scanner {
  camera: Camera
  private closed = false
  private readingPhotos = false
  private lastPrompt = ''
  private holdUntil = 0
  private lastSeen = performance.now()
  private lastFound = performance.now()
  private found = ''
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
      this.readingPhotos = true
      let misses = 0
      for (const file of files) {
        let detections: Detection[] = []
        try {
          detections = big ? await bigPhoto(file, engine, big) : engine.detectAll(await photo(file))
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
    this.closed = true
    this.camera.dispose()
  }
  private notice(text: string, duration = 0) {
    $('.status').textContent = text
    this.holdUntil = performance.now() + duration
  }
  // Why is there no side of a big cube?
  private advice() {
    const cube = this.camera.zoom?.cube
    if (!cube) return t('Hold one side flat to the camera.', 'Halte eine Seite gerade vor die Kamera.')
    return cube === 'far'
      ? t('Move closer.', 'Komm näher.')
      : t('Show one whole side. Keep fingers off the colors.', 'Zeig eine ganze Seite. Lass die Farben frei.')
  }
  private overlay(detections: Detection[]) {
    const now = performance.now()
    if (detections.length) this.lastSeen = now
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
  }
}
