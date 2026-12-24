// Notation badge always shown next to the turn title on 5×5 and 7×7.
export function moveTag(move: string): string {
  return `<code class="big-move-tag">${move.replace("'", '′')}</code>`
}
