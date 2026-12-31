import { expect, test } from 'vitest'
import type { Outbound } from '../src/domain/types'
import { sortBySeq } from '../src/lib/outboundGroups'

let n = 0
const o = (p: Partial<Outbound>): Outbound => ({
  id: `o${n++}`, baseDate: '2026-11-05', seq: null, center: null, bnlInDate: null, bl: null, hull: null, po: null, item: null,
  qtyText: null, qtyRequested: null, qtyTotal: null, weightKg: null, cbm: null, boxNo: null, destination: null, gateTime: null,
  memo: null, inspectedDate: null, requester: null, arriveDate: null, location: null, sameDay: false, raw: {}, ...p,
})

test('배차표 전: 출고번호 순, 번호 없는 건은 뒤에 원래 순서대로', () => {
  const xs = [o({ seq: 12, item: 'C' }), o({ seq: null, item: 'X' }), o({ seq: 2, item: 'A' }), o({ seq: null, item: 'Y' }), o({ seq: 7, item: 'B' })]
  expect(sortBySeq(xs).map((x) => x.item)).toEqual(['A', 'B', 'C', 'X', 'Y'])
})

import { groupByDispatch, truckBls } from '../src/lib/outboundGroups'
const dp = (line: number, arrive: string | null, vehicles: string, invar = false, note: string | null = null) => ({ line, arrive, vehicles, note, invar })

test('배차 묶음: 도착일 구역(당착 먼저, INVAR는 같은 날 뒤) 안에 차량 줄 순서대로', () => {
  const s = groupByDispatch([
    o({ seq: 21, weightKg: 100, dispatch: dp(5, '2026-11-11', '11T×2', true) }),
    o({ seq: 4, weightKg: 300, dispatch: dp(3, '2026-11-11', '1T×1', false, '광양 - 테스트') }),
    o({ seq: 9, dispatch: dp(0, null, '') }),
    o({ seq: 2, weightKg: 200, dispatch: dp(2, null, '5T×1') }),
    o({ seq: 3, weightKg: 50, dispatch: dp(2, null, '5T×1') }),
  ])
  expect(s.map((x) => [x.arrive, x.invar])).toEqual([[null, false], ['2026-11-11', false], ['2026-11-11', true]])
  expect(s[0].groups.map((g) => [g.vehicles, g.items.map((i) => i.seq), g.weightKg])).toEqual([['5T×1', [2, 3], 250], ['', [9], 0]])
  expect(s[1].groups[0]).toMatchObject({ vehicles: '1T×1', note: '광양 - 테스트' })
})

import { seqLabel } from '../src/lib/outboundGroups'
test('seqLabel: 이어지는 순번은 범위로', () => {
  expect(seqLabel([1])).toBe('1')
  expect(seqLabel([2, 3])).toBe('2, 3')
  expect(seqLabel([12, 13, 14, 15, 16, 17, 18, 19, 30])).toBe('12~19, 30')
  expect(seqLabel([31, 20, 21])).toBe('20, 21, 31')
  expect(seqLabel([])).toBe('')
  expect(seqLabel([5, 5, 6, 6, 7])).toBe('5~7') // 한 순번에 여러 건
})

import { vehicleChips } from '../src/lib/outboundGroups'
test('vehicleChips: 차종별 그림과 색', () => {
  const tones = (v: string) => vehicleChips(v).map((c) => c.tone)
  expect(vehicleChips('8T×1 · 5T×1')).toEqual([{ label: '8T×1', tone: 't8' }, { label: '5T×1', tone: 't5' }])
  expect(tones('1T×1 · 3.5T×1')).toEqual(['t1', 't5'])
  expect(tones('11T×2 · 25T×1 · TR×1 · LB×1')).toEqual(['t11', 't25', 'ttr', 'tlb']) // 트레일러와 LB는 다른 그림
  expect(tones('4대')).toEqual(['t0'])
  expect(tones('-×1')).toEqual(['t0'])
  expect(vehicleChips('')).toEqual([])
})

test('차량 카드 B/L: 하나면 전체, 여럿이면 끝 4자리, 급한 것 먼저, 6개부터 4개만', () => {
  const items = (n: number, hot = -1) => Array.from({ length: n }, (_, i) => o({ bl: `TESTBL100${i}`, sameDay: i === hot }))
  const show = (xs: Outbound[]) => { const r = truckBls(xs, (x) => x.sameDay); return [r.shown.map((b) => b.text + (b.hot ? '!' : '')).join(' '), r.more] }
  expect(show(items(1))).toEqual(['TESTBL1000', 0])
  expect(show([...items(1), ...items(1), o({})])).toEqual(['TESTBL1000', 0]) // 같은 B/L이 여러 줄, B/L 없는 줄
  expect(show(items(5))).toEqual(['1000 1001 1002 1003 1004', 0])
  expect(show(items(6, 5))).toEqual(['1005! 1000 1001 1002', 2])
  expect(show([o({})])).toEqual(['', 0])
})
