import { expect, test } from 'vitest'
import { isUrgent } from '../src/lib/urgent'

test('비고에 긴급이 들어 있으면 긴급건', () => {
  expect(isUrgent('긴급 반출')).toBe(true)
  expect(isUrgent('오전 긴급건')).toBe(true)
  expect(isUrgent('일반')).toBe(false)
  expect(isUrgent(null)).toBe(false)
})

import { inspectNote, needsInspection } from '../src/lib/urgent'
test("출하요청서 '입고 검수 일자'에 대기가 있으면 검사필요", () => {
  expect(needsInspection({ inspectedDate: null, raw: { 입고검수일자: '검수대기' } })).toBe(true)
  expect(needsInspection({ inspectedDate: null, raw: { 입고검수일자: '대기' } })).toBe(true)
  expect(needsInspection({ inspectedDate: '2026-11-01', raw: {} })).toBe(false)
  expect(needsInspection({ inspectedDate: null, raw: { 입고검수일자: '-' } })).toBe(false)
})

test("'입고 검수 일자'에 적힌 말은 그대로, 날짜·빈칸·'-'는 없음", () => {
  const note = (t?: string, inspectedDate: string | null = null) => inspectNote({ inspectedDate, raw: t === undefined ? {} : { 입고검수일자: t } })
  expect(note('검수대기')).toBe('검수대기')
  expect(note('TEST1 빼고\n잔량 전량')).toBe('TEST1 빼고 잔량 전량')
  expect(note('-')).toBeNull()
  expect(note()).toBeNull()
  expect(note('검수대기', '2026-11-01')).toBeNull()
})
