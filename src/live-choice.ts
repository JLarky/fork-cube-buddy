// Is Live on for this cube? A cube scanned with the camera starts with it, any
// other without. Switching by hand changes it for as long as we have this cube:
// through its shuffle, its solution and its lesson, and after a reload.
export type Choice = { on: boolean; saved?: Record<string, string> } // the start of the cube at each place where it is saved

let choice: Choice = { on: false }
const known = new Map<string, Choice>()
const key = (place: string, start: string) => `${place}:${start}`

export const liveOn = () => choice.on
export const liveChoice = () => choice
export const useChoice = (next: Choice) => {
  choice = next
}
export function setLive(on: boolean) {
  choice.on = on
  store()
}
// This cube is now the one saved at this place: `solve`, `learn`, `learn5`...
export function keepLive(place: string, start: string) {
  if (choice.saved?.[place] === start) return
  choice.saved = { ...choice.saved, [place]: start }
  known.set(key(place, start), choice)
  store()
}
// Take up a saved cube. One that we don't know, as from a link, has Live off.
export function loadLive(place: string, start: string) {
  choice = known.get(key(place, start)) ?? { on: localStorage.getItem(`live:${place}`) === start }
}
function store() {
  try {
    for (const [place, start] of Object.entries(choice.saved ?? {})) {
      // Another cube may be saved there by now.
      const now = known.get(key(place, start)) === choice
      if (now) localStorage.setItem(`live:${place}`, choice.on ? start : '')
    }
  } catch {
    // Then it only lasts until a reload.
  }
}
