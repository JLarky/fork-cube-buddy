// The page has one big-cube camera. Include the gap between captures so
// work on the main thread counts even when the detector itself is quick.
export const liveBudget = new class {
  private cost = 0
  private previous?: number

  sample(at: number, age: number) {
    const gap = this.previous === undefined ? 0 : at - this.previous
    this.previous = at
    const cost = Math.max(age, gap - 100)
    this.cost = this.cost ? .75 * this.cost + .25 * cost : cost
  }

  reset() {
    this.cost = 0
    this.previous = undefined
  }

  get slow() { return this.cost > 150 }
  get drawInterval() { return !this.cost ? 0 : this.slow ? 100 : this.cost > 75 ? 66 : 33 }
  get searchTime() { return this.slow ? 1 : this.cost > 75 ? 2 : 5 }
  get searchRest() { return this.slow ? 32 : this.cost > 75 ? 12 : 1 }
  trackerInterval(holding: boolean) {
    if (this.slow) return holding ? 250 : Infinity
    return holding ? 80 : this.cost > 75 ? 250 : 125
  }
}()
