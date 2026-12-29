import { expect, test } from 'vitest'
import { addDays, daysBetween, formatDay, formatMD, monthRange, todayIso, weekRange, keptDate, pickedDate } from '../src/lib/dates'

const now = new Date(2026, 10, 5) // 목요일

test('표시 형식', () => {
  expect(formatMD('2026-11-05')).toBe('11.5')
  expect(formatDay('2026-11-05')).toBe('11.5 (목)')
  expect(formatDay('2026-11-08')).toBe('11.8 (일)')
})

test('날짜 계산', () => {
  expect(todayIso(now)).toBe('2026-11-05')
  expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
  expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
  expect(daysBetween('2026-11-02', '2026-11-04')).toEqual(['2026-11-02', '2026-11-03', '2026-11-04'])
})

test('이번 주(월~일)와 이번 달', () => {
  expect(weekRange(now)).toEqual({ from: '2026-11-02', to: '2026-11-08' })
  expect(weekRange(new Date(2026, 10, 8))).toEqual({ from: '2026-11-02', to: '2026-11-08' }) // 일요일
  expect(monthRange(now)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
  expect(monthRange(new Date(2028, 1, 10))).toEqual({ from: '2028-02-01', to: '2028-02-29' })
})

import { stepWorkday } from '../src/lib/dates'
test('입출고 날짜 넘기기: 토·일은 건너뛰되, 그 주말에 자료가 있으면 멈춘다', async () => {
  const none = async () => false
  expect(await stepWorkday('2026-12-04', 1, none)).toBe('2026-12-07') // 금 → 월
  expect(await stepWorkday('2026-12-07', -1, none)).toBe('2026-12-04') // 월 → 금
  expect(await stepWorkday('2026-12-02', 1, none)).toBe('2026-12-03') // 평일은 하루씩
  const satHas = async (d: string) => d === '2026-12-05'
  expect(await stepWorkday('2026-12-04', 1, satHas)).toBe('2026-12-05') // 토요일 입고가 있으면 보여 준다
  expect(await stepWorkday('2026-12-07', -1, satHas)).toBe('2026-12-05')
})

test('고른 날짜: 지난 날짜는 다음 날에도 그대로, 그날의 오늘을 골랐으면 다음 날 새 오늘을 따라간다', () => {
  expect(keptDate(pickedDate('2026-12-24', '2026-12-29'), '2026-12-29')).toBe('2026-12-24')
  expect(keptDate(pickedDate('2026-12-24', '2026-12-29'), '2026-12-30')).toBe('2026-12-24')
  expect(keptDate(pickedDate('2026-12-29', '2026-12-29'), '2026-12-29')).toBe('2026-12-29')
  expect(keptDate(pickedDate('2026-12-29', '2026-12-29'), '2026-12-30')).toBeNull()
  expect(keptDate(null, '2026-12-29')).toBeNull()
})
