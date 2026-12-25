import { expect, test } from 'vitest'
import { dayItems, workLines, workSums, workText, type RiWork } from '../src/inspection/work'
import type { RiItem } from '../src/parsers/ri'

const D = '2026-12-23'
const item = (bl: string, baseDate: string, idx = 0): RiItem => ({
  baseDate, idx, bl, po: null, hull: null, qtyText: null, item: null, wms: null, presWork: null, presReport: null, box: null, riLocation: null, note: null,
})
const work = (bl: string, ...counts: [number, number, number]): RiWork => ({ bl, counts })
const ids = (xs: RiItem[]) => xs.map((x) => `${x.bl}@${x.baseDate}`)

test('작업 카드: 단계마다 그날 한 B/L 수와 박스 수, 되돌려 줄어든 B/L은 세지 않는다', () => {
  expect(workSums([work('A', 3, 3, 0), work('B', 5, 0, 0), work('C', 0, -2, 4)])).toEqual([{ bls: 2, boxes: 8 }, { bls: 1, boxes: 3 }, { bls: 1, boxes: 4 }])
  expect(workSums([])).toEqual([{ bls: 0, boxes: 0 }, { bls: 0, boxes: 0 }, { bls: 0, boxes: 0 }])
})

test('어제 작업표의 B/L을 오늘 작업하면 오늘에 나오고 어제에서는 빠진다', () => {
  const old = [item('A', '2026-12-22'), item('B', '2026-12-22', 1)]
  expect(ids(dayItems(D, [item('C', D)], ['A'], [], old))).toEqual(['C@2026-12-23', 'A@2026-12-22'])
  expect(ids(dayItems('2026-12-22', old, [], ['A'], []))).toEqual(['B@2026-12-22'])
})

test('오늘 옮겨 온 것을 내일 또 작업하면 오늘에서도 빠진다', () => {
  expect(dayItems(D, [], ['A'], ['A'], [item('A', '2026-12-22')])).toEqual([])
})

test('오늘 작업표에 이미 있으면 옛 작업표 줄을 더하지 않는다', () => {
  expect(ids(dayItems(D, [item('A', D)], ['A'], [], [item('A', '2026-12-22')]))).toEqual(['A@2026-12-23'])
})

test('작업표가 여러 날이면 그날까지의 가장 최근 것, 없으면 가장 가까운 뒤의 것을 쓴다', () => {
  const others = [item('A', '2026-12-24'), item('A', '2026-12-21'), item('A', '2026-12-22'), item('A', '2026-12-22', 1), item('B', '2026-12-25'), item('B', '2026-12-24')]
  expect(ids(dayItems(D, [], ['A', 'B'], [], others))).toEqual(['A@2026-12-22', 'A@2026-12-22', 'B@2026-12-24'])
})

test('한 작업 목록: 그 단계를 한 B/L만 호선 순으로, 여러 줄의 품명은 모으고 작업표가 없어도 빠지지 않는다', () => {
  const rows = [{ ...item('A', D), hull: '10', item: '테스트\n배관' }, { ...item('A', D, 1), hull: '10', item: '테스트 판재' }, { ...item('B', D), hull: '9', item: '테스트 배관' }]
  const lines = workLines([work('X', 2, 0, 0), work('A', 3, 0, 0), work('B', 1, 0, 0), work('C', -1, 2, 0)], 0, rows)
  expect(lines.map((x) => x.bl)).toEqual(['B', 'A', 'X'])
  expect(workText('12.23 RI 박스해체', lines)).toBe('12.23 RI 박스해체 3건 (6박스)\n- 호선 9 / 테스트 배관 / B / 1박스\n- 호선 10 / 테스트 배관, 테스트 판재 / A / 3박스\n- X / 2박스')
})
