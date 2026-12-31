import { expect, test } from 'vitest'
import type { Outbound } from '../src/domain/types'
import { todosOf } from '../src/lib/todo'

const o = (p: Partial<Outbound>) => ({ bl: 'TESTBL1', inspectedDate: null, sameDay: false, raw: {}, dispatch: null, ...p }) as Outbound
const wait = { raw: { 입고검수일자: '대기' } }
const line = (n: number) => ({ line: n, arrive: null, vehicles: n ? '5T×1' : '', note: null, invar: false })

test('검사필요는 엑셀의 입고 검수 일자만 본다', () => {
  expect(todosOf(o(wait), false)).toEqual(['검사필요'])
  expect(todosOf(o({ inspectedDate: '2026-12-01' }), false)).toEqual([])
})

test('당일착: 배차 전에 이미 나간 건은 빼고, 검사와 겹치면 둘 다', () => {
  expect(todosOf(o({ sameDay: true }), false)).toEqual(['당일착'])
  expect(todosOf(o({ sameDay: true, dispatch: line(2) }), true)).toEqual(['당일착'])
  expect(todosOf(o({ sameDay: true, dispatch: line(0) }), true)).toEqual([])
  expect(todosOf(o({ sameDay: true }), true)).toEqual([])
  expect(todosOf(o({ sameDay: true, ...wait }), false)).toEqual(['검사필요', '당일착'])
})
