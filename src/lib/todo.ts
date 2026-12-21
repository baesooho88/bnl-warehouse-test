import type { Outbound } from '../domain/types'
import { inspectLabel, type ProgressMap } from '../inspection/progress'

/** 상차 전에 확인할 일. 박스해체·검사가 남았으면 '검사필요', 검사까지 끝났으면 '재포장 대기' */
export const TODOS = ['검사필요', '재포장 대기', '당일착'] as const
export type Todo = (typeof TODOS)[number]

/** 배차표가 온 날인데 배차에 없는 건은 배차 전에 이미 나갔다 → 당일착이어도 챙길 일이 아니다 */
export function todosOf(x: Outbound, progress: ProgressMap | undefined, dispatched: boolean): Todo[] {
  const ri = inspectLabel(x, progress)
  const out: Todo[] = ri ? [ri.startsWith('재포장') ? '재포장 대기' : '검사필요'] : []
  if (x.sameDay && !(dispatched && !x.dispatch?.line)) out.push('당일착')
  return out
}

/** '11T×2 · 5T×1' → 3대. 배차 전 출발('')은 0대 */
export const truckCount = (vehicles: string) =>
  vehicles.split(' · ').filter(Boolean).reduce((n, v) => n + Number(v.match(/×(\d+)/)?.[1] ?? 1), 0)
