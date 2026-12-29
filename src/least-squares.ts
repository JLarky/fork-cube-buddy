// Small dense normal equations for homographies and rigid pose updates.
export class LeastSquares {
  private rows: Float64Array[]
  constructor(private n: number) {
    this.rows = Array.from({ length: n }, () => new Float64Array(n + 1))
  }
  add(j: number[], error: number, w = 1) {
    for (let i = 0; i < this.n; i++) {
      const a = j[i] * w
      for (let k = 0; k < this.n; k++) this.rows[i][k] += a * j[k]
      this.rows[i][this.n] += a * error
    }
  }
  solve(damping = 1e-8) {
    const a = this.rows
    for (let i = 0; i < this.n; i++) a[i][i] += damping
    for (let i = 0; i < this.n; i++) {
      const pivot = a[i][i]
      for (let k = i; k <= this.n; k++) a[i][k] /= pivot
      for (let j = 0; j < this.n; j++) {
        if (j === i) continue
        const factor = a[j][i]
        for (let k = i; k <= this.n; k++) a[j][k] -= factor * a[i][k]
      }
    }
    return a.map((row) => row[this.n])
  }
}
