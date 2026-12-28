import { expect, test } from 'vitest'
import { dayEntries, monthBounds, monthGrid, monthOf, normalizeName, shiftMonth, suggestNames } from '../src/vacation/calendar'

test('monthGrid 2026-11: 일요일 시작, 5주, 30일', () => {
  const g = monthGrid('2026-11')
  expect(g.length).toBe(5)
  expect(g.every((w) => w.length === 7)).toBe(true)
  expect(g[0][0]).toBe('2026-11-01')
  expect(g[4].filter(Boolean).at(-1)).toBe('2026-11-30')
  expect(g[4].slice(2).every((d) => d === null)).toBe(true)
})
test('monthGrid 2026-02(28일, 일요일 시작)은 4주, 2028-02(윤년)는 29일', () => {
  expect(monthGrid('2026-02').length).toBe(4)
  expect(monthGrid('2028-02').flat().filter(Boolean).at(-1)).toBe('2028-02-29')
})
test('monthGrid 2026-08: 1일이 토요일이면 앞 6칸이 비고 6주', () => {
  const g = monthGrid('2026-08')
  expect(g[0].slice(0, 6)).toEqual([null, null, null, null, null, null])
  expect(g[0][6]).toBe('2026-08-01')
  expect(g.length).toBe(6)
})
test('shiftMonth: 해 넘김', () => {
  expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  expect(shiftMonth('2026-01', -1)).toBe('2025-12')
})
test('monthOf, monthBounds', () => {
  expect(monthOf('2026-11-06')).toBe('2026-11')
  expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
})
test('normalizeName: 앞뒤 공백만 제거, 빈 값·21자는 null', () => {
  expect(normalizeName('  김 OO ')).toBe('김 OO')
  expect(normalizeName('   ')).toBeNull()
  expect(normalizeName('가'.repeat(20))).toBe('가'.repeat(20))
  expect(normalizeName('가'.repeat(21))).toBeNull()
})
test('suggestNames: 친 글자로 시작하는 이름만(배 → 배씨), 이미 다 친 이름은 빼고 최대 8개', () => {
  const names = ['배테스트', '김배테', '배가', '이을', '배나']
  expect(suggestNames(names, '배')).toEqual(['배테스트', '배가', '배나'])
  expect(suggestNames(names, ' 배가 ')).toEqual([])
  expect(suggestNames(names, '')).toEqual([])
  expect(suggestNames(Array.from({ length: 20 }, (_, i) => `배${i}`), '배')).toHaveLength(8)
})

test('일정은 30자까지, 휴가 이름은 20자까지', () => {
  expect(normalizeName('가'.repeat(30), 30)).toBe('가'.repeat(30))
  expect(normalizeName('가'.repeat(21))).toBeNull()
})
test('dayEntries: 일정 먼저(시간 없는 것 → 시간순), 그다음 휴가는 들어온 순서', () => {
  const e = (id: number, type: string, time: string | null = null) => ({ id, date: '2026-11-10', name: `n${id}`, type, time })
  expect(dayEntries([e(1, '연차'), e(2, '일정', '14:00'), e(3, '기타'), e(4, '일정', '09:30'), e(5, '일정')] as never).map((x) => x.id)).toEqual([5, 4, 2, 1, 3])
})

import { weekdayGrid } from '../src/vacation/calendar'
test('weekdayGrid: 월~금 다섯 칸만, 평일이 하나도 없는 주는 뺀다', () => {
  const g = weekdayGrid('2026-08') // 8.1(토)·8.2(일)로 시작 → 첫 주는 평일이 없어 빠진다
  expect(g.every((w) => w.length === 5)).toBe(true)
  expect(g[0]).toEqual(['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07'])
  expect(g.flat().filter(Boolean).at(-1)).toBe('2026-08-31') // 31일(월)
  expect(g.flat().some((d) => d === '2026-08-08')).toBe(false) // 토요일 없음
  expect(weekdayGrid('2026-12')[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
})
