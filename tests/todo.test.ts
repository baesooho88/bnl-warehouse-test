import { expect, test } from 'vitest'
import type { Outbound } from '../src/domain/types'
import type { Progress } from '../src/inspection/progress'
import { todosOf, truckCount } from '../src/lib/todo'

const o = (p: Partial<Outbound>) => ({ bl: 'TESTBL1', inspectedDate: null, sameDay: false, raw: {}, dispatch: null, ...p }) as Outbound
const p = (counts: Progress['counts'], x: Partial<Progress> = {}): Progress => ({ total: 3, counts, noRepack: false, doneAt: null, ...x })
const wait = { raw: { 입고검수일자: '대기' } }
const line = (n: number) => ({ line: n, arrive: null, vehicles: n ? '5T×1' : '', note: null, invar: false })

test('검사가 끝나기 전까지는 검사필요, 그다음은 재포장 대기, 다 끝나면 없음', () => {
  expect(todosOf(o(wait), undefined, false)).toEqual(['검사필요'])
  expect(todosOf(o(wait), new Map([['TESTBL1', p([1, 0, 0])]]), false)).toEqual(['검사필요'])
  expect(todosOf(o(wait), new Map([['TESTBL1', p([3, 3, 1])]]), false)).toEqual(['재포장 대기'])
  expect(todosOf(o(wait), new Map([['TESTBL1', p([3, 3, 3])]]), false)).toEqual([])
  expect(todosOf(o(wait), new Map([['TESTBL1', p([3, 3, 0], { noRepack: true })]]), false)).toEqual([])
})

test('당일착: 배차 전에 이미 나간 건은 빼고, 검사와 겹치면 둘 다', () => {
  expect(todosOf(o({ sameDay: true }), undefined, false)).toEqual(['당일착'])
  expect(todosOf(o({ sameDay: true, dispatch: line(2) }), undefined, true)).toEqual(['당일착'])
  expect(todosOf(o({ sameDay: true, dispatch: line(0) }), undefined, true)).toEqual([])
  expect(todosOf(o({ sameDay: true }), undefined, true)).toEqual([])
  expect(todosOf(o({ sameDay: true, ...wait }), undefined, false)).toEqual(['검사필요', '당일착'])
})

test('차량 대수', () => {
  expect(truckCount('11T×2 · 5T×1')).toBe(3)
  expect(truckCount('TR×1')).toBe(1)
  expect(truckCount('')).toBe(0)
})
