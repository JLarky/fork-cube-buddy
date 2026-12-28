import type { CubeOptions } from '../cube'

// Live can show a movement on the big cube of any page, and give it back.
export const look: { at?: (show?: { state: string; options: CubeOptions }) => void } = {}
