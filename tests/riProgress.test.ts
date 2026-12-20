import { expect, test } from 'vitest'
import { inspectLabel, riTarget, setCount, stepLabel, stepOf, undoLast, withTarget } from '../src/inspection/progress'

const start = withTarget(undefined, 8)

test("대상 박스 수는 '중 N Box', 같은 B/L 여러 줄이면 가장 큰 값", () => {
  expect(riTarget([{ qtyText: '전량[183]\n중 6Box' }])).toBe(6)
  expect(riTarget([{ qtyText: '전량[5]\n중 2Box' }, { qtyText: '전량[5]\n중 3Box' }])).toBe(3)
  expect(riTarget([{ qtyText: null }])).toBe(1)
})

test('해체 → 검사 → 재포장, 재포장까지 끝나야 완료', () => {
  expect(stepLabel(start)).toBe('해체 대기')
  const a = setCount(start, 0, 8)
  expect(stepLabel(a)).toBe('검사 대기')
  expect(stepLabel(setCount(a, 1, 4))).toBe('검사 중')
  const b = setCount(a, 1, 8)
  expect(stepLabel(b)).toBe('재포장 대기')
  expect(stepOf({ ...b, noRepack: true })).toBeNull()
  const c = setCount(b, 2, 8)
  expect(stepOf(c)).toBeNull()
  expect(stepLabel(undoLast(c))).toBe('재포장 대기')
  expect(stepLabel(undoLast({ ...b, noRepack: true }))).toBe('재포장 대기')
})

test('앞 단계보다 많이 할 수 없고, 앞 단계를 줄이면 뒤도 줄어든다', () => {
  expect(setCount(start, 1, 4).counts).toEqual([4, 4, 0])
  expect(setCount({ ...start, counts: [8, 8, 5] }, 0, 3).counts).toEqual([3, 3, 3])
  expect(setCount(start, 0, 99).counts).toEqual([8, 0, 0])
  expect(setCount(start, 0, -1).counts).toEqual([0, 0, 0])
})

test('작업표의 대상이 늘면 다시 남은 일이 생기고, 줄면 완료 그대로', () => {
  const done = { total: 3, counts: [3, 3, 3] as [number, number, number], noRepack: false, doneAt: '2026-12-01T00:00:00Z' }
  expect(stepOf(withTarget(done, 5))).toBe(0)
  expect(stepOf(withTarget(done, 2))).toBeNull()
})

test("출고 표시: 시작 전이면 '검사필요', 시작했으면 지금 단계, 다 끝나면 없음", () => {
  const x = { inspectedDate: null, raw: { 입고검수일자: '대기' }, bl: 'BL1' }
  const m = (p: typeof start) => new Map([['BL1', p]])
  const repack = { ...start, counts: [8, 8, 0] as [number, number, number] }
  expect(inspectLabel(x)).toBe('검사필요')
  expect(inspectLabel({ ...x, bl: 'BL2' }, m(repack))).toBe('검사필요')
  expect(inspectLabel(x, m(repack))).toBe('재포장 대기')
  expect(inspectLabel({ ...x, inspectedDate: '2026-12-01', raw: {} }, m(repack))).toBe('재포장 대기')
  expect(inspectLabel(x, m({ ...start, counts: [8, 8, 8] }))).toBeNull()
})
