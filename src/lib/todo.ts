import type { Outbound } from '../domain/types'
import { needsInspection } from './urgent'

/** 상차 전에 확인할 일. '검사필요'는 출하요청서의 입고 검수 일자에 '…대기'라고 적힌 건(RI 탭의 진행과는 잇지 않는다: 사용자 요청) */
export const TODOS = ['검사필요', '당일착'] as const
export type Todo = (typeof TODOS)[number]

/** 배차표가 온 날인데 배차에 없는 건은 배차 전에 이미 나갔다 → 당일착이어도 챙길 일이 아니다 */
export function todosOf(x: Outbound, dispatched: boolean): Todo[] {
  const out: Todo[] = needsInspection(x) ? ['검사필요'] : []
  if (x.sameDay && !(dispatched && !x.dispatch?.line)) out.push('당일착')
  return out
}
