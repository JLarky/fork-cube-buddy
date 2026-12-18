// Only screen names go in the URL. Keep the corresponding snapshots in this
// document, not history.state (which a browser may write to disk). A reload
// can always reopen a public screen; private solves use the usual Resume flow.
type Page = { id: string; name: string; restore: () => void }

export class Navigation {
  private pages: Page[] = []
  private index = -1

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
        this.pages[index].restore()
      }
    }
    window.addEventListener('popstate', visit)
  }

  show(name: string, restore: () => void) {
    const current = this.pages[this.index]
    if (current?.name === name) {
      // A new physical turn, changed sticker, etc. updates the same stop.
      current.restore = restore
      return
    }
    const previous = this.pages[this.index - 1]
    if (previous?.name === name && (current.name !== 'solve' || !name || name === 'practice')) {
      // Closing a preview or going back in the UI must not push another
      // copy of the parent. The UI has already rendered the destination.
      previous.restore = restore
      this.index--
      history.back()
      return
    }
    // Don't revisit a running search (any size) or reopen the camera after a scan.
    const replace = !current || /(^|\/)search$/.test(current.name) || current.name === 'scan'
    const id = crypto.getRandomValues(new Uint32Array(2)).join('-')
    const url = location.pathname + location.search + (name ? '#' + name : '')
    if (replace) history.replaceState({ buddy: id }, '', url)
    else history.pushState({ buddy: id }, '', url)
    if (!current || !replace) this.index++
    this.pages.splice(this.index, Infinity, { id, name, restore })
    if (this.pages.length > 64) {
      this.pages.shift()
      this.index--
    }
    // Keep inline previews, pattern tabs and successive paint faces in
    // place even when a small phone had to scroll to the controls.
    if (current && !['preview', 'outcome', 'patterns/undo'].includes(name) && !name.startsWith('colors/')) {
      window.scrollTo(0, 0)
    }
  }
}
