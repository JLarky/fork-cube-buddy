import type { Cue } from './lines'
import { Camera, liveSize, photo } from './camera'
import { COLORS, hex } from './palette'
import { side, type Corner, type Engine } from './engine'
import { $, back, btn, icon, mirrorTool, t, tool } from './ui'

const order = 'FRBLUD'
const size = liveSize

export type Prompt2 = { state: string; known: number; title: string; hint: string; cues: Cue[] }

const tiles = (colors: string) =>
  `<div class="grid two">${[...colors].map((c) => (c === '?' ? '<i class="unread"></i>' : `<i style="--c:${COLORS[c]}"></i>`)).join('')}</div>`

// The camera view for a 2x2: one corner at a time, three sides at once.
// Setup2 owns what was seen; this only shows the camera and the progress.
export class Scanner2 {
  camera: Camera<Corner>
  private closed = false
  private readingPhotos = false
  private lastPrompt = ''
  private holdUntil = 0
  private lastSeen = performance.now()
  private known = 0
  constructor(
    engine: Engine,
    private speak: (cues: Cue[]) => void,
    receive: (corners: Corner[], snapshot: boolean) => void,
  ) {
    const photos = t('Choose photos', 'Fotos auswählen')
    $('main').innerHTML = `<section class="work scan two">
      ${back('cancel')}<div class="split"><div class="camera-area">
        <div class="feed"><svg class="samples" viewBox="0 0 ${size} ${size}"></svg><div class="status"></div></div>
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
      <div id="scan-help">${btn('switch-manual', t('Enter colors instead', 'Farben selbst wählen'), 'Palette', 'link')}</div>
      <small>${icon('LockKeyhole', 15)}${t('Photos stay on this device.', 'Fotos bleiben auf diesem Gerät.')}</small></div></div></section>`
    this.notice(t('Starting camera…', 'Kamera startet…'))
    this.camera = new Camera<Corner>(
      (corners, snapshot) => {
        if (this.closed || this.readingPhotos) return
        this.overlay(corners)
        if (!corners.length && snapshot)
          this.notice(t('Show me a corner: three sides at once.', 'Zeig mir eine Ecke: drei Seiten auf einmal.'), 2200)
        if (corners.length) receive(corners, snapshot)
      },
      (devices, selected) => {
        const picker = $<HTMLSelectElement>('#cameras')
        picker.hidden = devices.length < 2
        picker.replaceChildren(
          ...devices.map(
            (d, i) =>
              new Option(d.label || `${t('Camera', 'Kamera')} ${i + 1}`, d.deviceId, false, d.deviceId === selected),
          ),
        )
        picker.onchange = () => this.camera.start(picker.value)
        this.notice(t('Looking for your cube…', 'Ich suche deinen Würfel…'))
      },
      () => {
        if (!this.closed)
          this.notice(
            t('No camera. Allow access or choose photos below.', 'Keine Kamera. Erlaube den Zugriff oder wähle unten Fotos aus.'),
          )
      },
      undefined,
      true,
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
        let corners: Corner[] = []
        try {
          corners = engine.detectCorner(await photo(file, size))
        } catch {
          /* skip unreadable images */
        }
        if (this.closed) return
        if (corners.length) receive(corners, true)
        else misses++
        if (this.closed) return
      }
      this.readingPhotos = false
      if (misses)
        this.notice(
          t('I missed a photo. Show a corner, a bit closer.', 'Ein Foto war unklar. Zeig eine Ecke, etwas näher.'),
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
  private overlay(corners: Corner[]) {
    const now = performance.now()
    if (corners.length) this.lastSeen = now
    if (corners.length || now - this.lastSeen > 150)
      $('.samples').innerHTML = corners
        .map((c) =>
          c.faces
            .map((f) => {
              if (f.colors.every((x) => x[0] + x[1] + x[2] === 0)) return ''
              const [a, b, d, e] = f.points
              const r = Math.max(2, Math.min(8, Math.hypot(a[0] - e[0], a[1] - e[1]) * 0.08))
              // Sticker centers sit halfway to the face's corners.
              const cx = (a[0] + b[0] + d[0] + e[0]) / 4,
                cy = (a[1] + b[1] + d[1] + e[1]) / 4
              const quad = [a, b, e, d].map(([x, y]) => `${cx + (x - cx) * 2},${cy + (y - cy) * 2}`).join(' ')
              return `<polygon points="${quad}"/>${f.points.map(([x, y], i) => (f.colors[i].some(Boolean) ? `<circle cx="${x}" cy="${y}" r="${r}" fill="${hex(f.colors[i])}"/>` : '')).join('')}`
            })
            .join(''),
        )
        .join('')
    if (now < this.holdUntil) return
    this.notice(
      now - this.lastSeen > 3500
        ? t('Move closer. Keep fingers off the colors.', 'Komm näher. Lass die Farben frei.')
        : !corners.length
          ? t('Show me a corner', 'Zeig mir eine Ecke')
          : t('Turn slowly…', 'Langsam drehen…'),
    )
  }
  update({ state, known, title, hint, cues }: Prompt2) {
    if (known > this.known) this.notice(`✓ ${known}/24`, 900)
    this.known = known
    if (this.lastPrompt !== title + hint) {
      this.lastPrompt = title + hint
      $('#prompt').innerHTML = `<h2>${title}</h2><p>${hint}</p>`
      this.speak(cues)
    }
    for (const f of order) {
      const panel = $(`[data-panel=${f}]`)
      const s = side(state, f)
      panel.innerHTML = tiles(s)
      panel.classList.toggle('empty', !s.replace(/\?/g, ''))
    }
    const collection = $('.collection')
    collection.dataset.count = String(known)
    collection.innerHTML = `<small>${t(`${known} of 24 squares`, `${known} von 24 Feldern`)}</small>`
  }
}
