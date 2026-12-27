// Work that takes a while, in short slices: ahead of time while nothing else is
// going on, or the rest of it at once when somebody needs the result.
export type Slices<T> = Generator<undefined, T>
export function sliced<T>(make: () => Slices<T>) {
  let work: Slices<T> | undefined, result: { value: T } | undefined
  const step = () => {
    if (result) return true
    const { done, value } = (work ??= make()).next()
    if (done) result = { value }
    return !!result
  }
  return {
    step,
    get value() {
      while (!step());
      return result!.value
    },
  }
}
export type Sliced = { step: () => boolean }

const SLICE = 8 // ms, so that nothing stutters
export function ahead(list: Iterator<Sliced>, done: () => void, slice = SLICE) {
  const idle = (run: () => void) => typeof requestIdleCallback === 'function' ? requestIdleCallback(run, { timeout: 200 }) : setTimeout(run, 16)
  let now = list.next()
  const run = () => {
    const end = performance.now() + slice
    while (!now.done && performance.now() < end) if (now.value.step()) now = list.next()
    if (now.done) done()
    else idle(run)
  }
  idle(run)
}
