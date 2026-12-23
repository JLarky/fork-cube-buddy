// Keep the screen on until the returned function is called. The browser lets
// go of the lock whenever the page is hidden, so ask again after that.
export function keepAwake() {
  let lock: WakeLockSentinel | undefined
  let over = false
  const ask = async () => {
    if (over || document.hidden) return
    lock = await navigator.wakeLock?.request('screen').catch(() => undefined)
    if (over) void lock?.release()
  }
  document.addEventListener('visibilitychange', ask)
  void ask()
  return () => {
    over = true
    document.removeEventListener('visibilitychange', ask)
    void lock?.release()
  }
}
