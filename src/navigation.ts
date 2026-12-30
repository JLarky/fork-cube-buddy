// Only screen names go in the URL. Keep the corresponding snapshots in this
// document, not history.state (which a browser may write to disk). A reload
// can always reopen a public screen; private solves use the usual Resume flow.
type Page = { id: string; name: string; restore: () => void; fresh?: boolean }

export class Navigation {
  private pages: Page[] = []
  private index = -1
  private restoring = false
  private fresh = false
  private replacing = false

  constructor(open: (name: string) => void) {
    const visit = () => {
      const name = location.hash.slice(1)
      const index = this.pages.findIndex((p) => p.id === history.state?.buddy && p.name === name)
      if (index < 0) {
        // A pasted anchor or an entry belonging to another document.
        this.pages = []
        this.index = -1
        open(name)
      } else if (index !== this.index) {
        this.index = index
        this.restoring = true
        this.pages[index].restore()
        this.restoring = false
      }
    }
    window.addEventListener('popstate', visit)
  }

  // The next page shown is a new stop, even with the name of this one or the
  // one before: Back leads here again.
  startOver() {
    this.fresh = true
  }

  replaceNext() { this.replacing = true }

  show(name: string, restore: () => void) {
    const { fresh, replacing } = this
    this.fresh = this.replacing = false
    const current = this.pages[this.index]
    if (current?.name === name && !fresh) {
      // A new physical turn, changed sticker, etc. updates the same stop.
      current.restore = restore
      return
    }
    const previous = this.pages[this.index - 1]
    if (!fresh && !replacing && !current?.fresh && previous?.name === name && (current.name !== 'solve' || !name || name === 'practice')) {
      // Closing a preview or going back in the UI must not push another
      // copy of the parent. The UI has already rendered the destination.
      previous.restore = restore
      this.index--
      history.back()
      return
    }
    // Don't revisit a running search or reopen the camera after a scan or a
    // recording. Learn can reopen on a different page based on saved progress.
    const replace =
      replacing || !current ||
      /^(learn\/)?(\dx\d\/)?(search|scan|record)$/.test(current.name) ||
      (this.restoring && current.name.startsWith('learn'))
    const id = crypto.getRandomValues(new Uint32Array(2)).join('-')
    const url = location.pathname + location.search + (name ? '#' + name : '')
    if (replace) history.replaceState({ buddy: id }, '', url)
    else history.pushState({ buddy: id }, '', url)
    if (!current || !replace) this.index++
    this.pages.splice(this.index, Infinity, { id, name, restore, fresh })
    // Long lessons can outlive the browser's history. Don't call back()
    // for a snapshot whose browser entry has already been discarded.
    if (this.pages.length > Math.min(64, history.length)) {
      this.pages.shift()
      this.index--
    }
    // Keep inline previews, pattern tabs and successive paint faces in
    // place even when a small phone had to scroll to the controls.
    if (current && !['preview', 'outcome', 'patterns/undo'].includes(name) && !/^(learn\/)?colors\//.test(name)) {
      window.scrollTo(0, 0)
    }
  }
}
