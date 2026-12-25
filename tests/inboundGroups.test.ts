import { expect, test } from 'vitest'
import type { Inbound } from '../src/domain/types'
import { containerStates, groupInbound } from '../src/lib/inboundGroups'

const x = (bl: string, cs: string[], port: Inbound['port'] = '신항') =>
  ({ id: bl, port, bl, containers: cs.map((no) => ({ no, type: null })) }) as unknown as Inbound

test('컨테이너 묶음이 같은 B/L은 한 묶음, 순서는 처음 나온 자리', () => {
  const g = groupInbound([x('A', ['C1']), x('B', ['C2', 'C3']), x('C', ['C1']), x('D', ['C3', 'C2']), x('E', [])])
  expect(g.map((xs) => xs.map((i) => i.bl))).toEqual([['A', 'C'], ['B', 'D'], ['E']])
})

test('부두가 다르거나 컨테이너가 없으면 묶지 않음', () => {
  expect(groupInbound([x('A', ['C1'], '북항'), x('B', ['C1'], '신항'), x('C', []), x('D', [])])).toHaveLength(4)
})

test('컨테이너 상태: 같이 실린 B/L은 한 대로 세고 가장 덜 진행된 상태를 따른다', () => {
  const st = containerStates([x('A', ['C1', 'C2']), x('B', ['C1'])], new Map([['A|C1', '반입됨'], ['B|C1', '입고됨'], ['A|C2', '반입됨']]))
  expect([...st]).toEqual([['C1', '입고됨'], ['C2', '반입됨']])
})
