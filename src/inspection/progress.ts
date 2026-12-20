import { needsInspection } from '../lib/urgent'
import type { RiItem } from '../parsers/ri'

/** B/L 하나의 RI 진행. counts = 단계별로 끝낸 박스 수 [해체, 검사, 재포장], 뒤 단계는 앞 단계를 넘지 못한다 */
export interface Progress {
  total: number
  counts: [number, number, number]
  noRepack: boolean
  doneAt: string | null
}
export type ProgressMap = ReadonlyMap<string, Progress>

export const STEPS = [
  { name: '박스해체', short: '해체' },
  { name: '검사', short: '검사' },
  { name: '재포장', short: '재포장' },
] as const

/** 이번 RI 대상 박스 수: '전량[5]\n중 3Box' → 3. 같은 B/L 여러 줄은 같은 화물을 나눠 적은 것이라 가장 큰 값 */
export const riTarget = (rows: Pick<RiItem, 'qtyText'>[]) =>
  Math.max(1, ...rows.map((x) => Number(x.qtyText?.match(/\][\s\S]*?(\d+)\s*box/i)?.[1] ?? 1)))

/** 작업표의 대상 수가 저장된 것보다 크면(추가 검사) 큰 쪽을 따른다 */
export const withTarget = (p: Progress | undefined, target: number): Progress =>
  p ? { ...p, total: Math.max(p.total, target) } : { total: target, counts: [0, 0, 0], noRepack: false, doneAt: null }

/** 지금 할 단계(0~2). 모두 끝났으면 null */
export function stepOf(p: Progress): 0 | 1 | 2 | null {
  if (p.counts[0] < p.total) return 0
  if (p.counts[1] < p.total) return 1
  return p.noRepack || p.counts[2] >= p.total ? null : 2
}

/** '검사 대기', 일부만 했으면 '검사 중' */
export const stepLabel = (p: Progress) => {
  const s = stepOf(p)
  return s === null ? null : `${STEPS[s].short} ${p.counts[s] > 0 ? '중' : '대기'}`
}

/** 한 단계의 박스 수를 정한다. 앞 단계가 모자라면 올리고, 뒤 단계가 넘치면 내린다 */
export function setCount(p: Progress, step: number, n: number): Progress {
  const v = Math.min(p.total, Math.max(0, n))
  const counts = p.counts.map((c, i) => (i < step ? Math.max(c, v) : i === step ? v : Math.min(c, v))) as Progress['counts']
  return { ...p, counts }
}

/** 완료된 건을 한 단계 되돌린다: 마지막으로 끝낸 단계가 다시 '대기' */
export const undoLast = (p: Progress): Progress => (p.noRepack ? { ...p, noRepack: false, counts: [p.counts[0], p.counts[1], 0] } : setCount(p, 2, 0))

/** 출고에 붙일 RI 표시. RI를 시작했으면 지금 단계(엑셀에 검수일이 들어와도 재포장 전이면 남는다), 아니면 엑셀 기준 '검사필요' */
export function inspectLabel(x: Parameters<typeof needsInspection>[0] & { bl: string | null }, progress?: ProgressMap): string | null {
  const p = x.bl ? progress?.get(x.bl) : undefined
  return p ? stepLabel(p) : needsInspection(x) ? '검사필요' : null
}
