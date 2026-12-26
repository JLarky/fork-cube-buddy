import type { Big } from '../size'
import { PLAN, type CenterPlan } from './centers'

// The end of a lesson's address: hold, cube, version of the plan and step.
export const address = ({ hold, start }: Pick<CenterPlan, 'hold' | 'start'>, step: string) => `${hold}/${start}/${PLAN}/${step}`
export const stepName = ({ moves, n }: CenterPlan, index: number) =>
  index < 0 ? 'hold' : index < moves.length ? String(index) : n === 5 ? 'centers' : 'done'

export function cubeOf(path: string[], n: Big) {
  const [hold, start] = path, step = path.at(-1)!
  return start?.length === 6 * n * n && !/[^URFDLB]/.test(start) && /^[URFDLB]{2}$/.test(hold) && /^(hold|done|centers|\d+)$/.test(step) &&
    (path.length === 3 || (path.length === 4 && /^v\d+$/.test(path[2]))) ? start : undefined
}

// Which step to open. Addresses had no version at first. There, and in those of any
// other version, steps mean something else now: begin with the first one.
export function stepIn(path: string[], plan: CenterPlan) {
  const step = path.at(-1)!
  if (path[2] !== PLAN) return -1
  // 'done' is where white is done. It ends the 7×7 lesson, and once ended all.
  const index = step === 'hold' ? -1 : step === 'done' ? plan.white : step === 'centers' ? plan.moves.length : Number(step)
  return path[0] === plan.hold && index <= plan.moves.length && (step === 'done' || stepName(plan, index) === step) ? index : undefined
}
