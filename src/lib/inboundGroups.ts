import type { Inbound } from '../domain/types'
import { CONTAINER_STATUSES, statusKey, type ContainerStatus } from '../inbound/containerStatus'

/**
 * 같은 부두에서 컨테이너 묶음이 똑같은 B/L들을 한 묶음으로(혼재: 컨테이너 하나에 B/L 여러 건). LCL은 같은 차에 실린 것끼리.
 * 순서는 처음 나온 자리. 컨테이너도 같은 차도 없는 건은 혼자.
 * shortcut: 컨테이너가 일부만 겹치는 B/L은 묶지 않음, 그런 파일이 나오면 겹침 기준으로 바꿀 것.
 */
export function groupInbound(items: Inbound[]): Inbound[][] {
  const groups = new Map<string, Inbound[]>()
  items.forEach((x, i) => {
    const key = x.containers.length ? `${x.port}|${[...new Set(x.containers.map((c) => c.no))].sort().join(',')}` : x.truck ? `차|${x.truck}` : `#${i}`
    groups.set(key, [...(groups.get(key) ?? []), x])
  })
  return [...groups.values()]
}

/** 컨테이너 번호마다 상태 하나. B/L 여러 건이 같이 실렸으면 가장 덜 진행된 상태 */
export function containerStates(items: Inbound[], statuses: ReadonlyMap<string, ContainerStatus>): Map<string, ContainerStatus> {
  const out = new Map<string, ContainerStatus>()
  for (const x of items) for (const { no } of x.containers) {
    const st = statuses.get(statusKey(x.bl, no)) ?? '입고예정'
    const cur = out.get(no)
    if (!cur || CONTAINER_STATUSES.indexOf(st) < CONTAINER_STATUSES.indexOf(cur)) out.set(no, st)
  }
  return out
}
