import { expect, test } from 'vitest'
import { parseDispatch } from '../src/parsers/dispatch'

const lines = [
  '당착',
  '1 : 11TX1 (부산 - 테스트A)',
  '2, 3 : 5TX1',
  '11월 11일 도착',
  '4 : 1TX1 (광양 - 테스트B)',
  '12 ~ 14, 30 : 11TX1',
  '20, 31 : TRTX1',
  '3 ~ 5 : 8TX1, 5TX1 (인바/09시)',
  '11월 11일 도착 (인바)',
  '21, 22 : 11TX2 (09시)',
  '25 : 1TX1 (해양/14시)',
  '아무 말',
]

test('머리줄은 도착일(당착=null), 줄마다 순번·차량·비고', () => {
  const { bySeq } = parseDispatch(lines, '2026-11-10')
  expect(bySeq.get(1)).toEqual({ line: 1, arrive: null, vehicles: '11T×1', note: '부산 - 테스트A', invar: false })
  expect(bySeq.get(2)).toEqual({ line: 2, arrive: null, vehicles: '5T×1', note: null, invar: false })
  expect(bySeq.get(4)?.arrive).toBe('2026-11-11')
})
test('순번 범위·나열 섞기, 트레일러, 여러 차량', () => {
  const { bySeq } = parseDispatch(lines, '2026-11-10')
  expect([12, 13, 14, 30].map((s) => bySeq.get(s)?.vehicles)).toEqual(['11T×1', '11T×1', '11T×1', '11T×1'])
  expect(bySeq.get(31)?.vehicles).toBe('TR×1')
  expect(bySeq.get(5)?.vehicles).toBe('8T×1 · 5T×1')
})
test('인바는 INVAR(머리줄 또는 비고), 해양 등 자재 이름은 비고에서 뺀다', () => {
  const { bySeq } = parseDispatch(lines, '2026-11-10')
  expect(bySeq.get(5)).toMatchObject({ invar: true, note: '09시' })
  expect(bySeq.get(21)).toMatchObject({ invar: true, note: '09시', vehicles: '11T×2' })
  expect(bySeq.get(25)).toMatchObject({ invar: true, note: '14시' })
})
test('두 번 나온 순번·읽지 못한 줄은 문제로 알려 준다(나중 줄이 이긴다)', () => {
  const { bySeq, problems } = parseDispatch(lines, '2026-11-10')
  expect(bySeq.get(3)?.line).toBe(6)
  expect(problems).toEqual(['순번 3 두 번 나옴', '순번 4 두 번 나옴', '읽지 못한 줄: 아무 말'])
})
test('도착 월이 기준월보다 많이 작으면 다음 해(12월 → 1월)', () => {
  expect(parseDispatch(['1월 2일 도착', '1 : 1TX1'], '2026-12-31').bySeq.get(1)?.arrive).toBe('2027-01-02')
})

test("차종 뒤 T 없이 쓴 줄도 읽는다: 'TRX4' → TR×4, 'LBX2' → LB×2", () => {
  const { bySeq, problems } = parseDispatch(['당착', '6, 7 : TRX4 (울산 - 테스트공장 / 25T)', '14 : LBX2 (보트/6650X2350X3250)'], '2026-11-11')
  expect(problems).toEqual([])
  expect(bySeq.get(6)).toMatchObject({ vehicles: 'TR×4', note: '울산 - 테스트공장 · 25T' })
  expect(bySeq.get(7)?.vehicles).toBe('TR×4')
  expect(bySeq.get(14)).toMatchObject({ vehicles: 'LB×2', note: '보트 · 6650X2350X3250' })
})

test('차량 없이 글만 쓴 순번 줄은 그 순번 배차 줄의 비고로 붙인다(배차 없는 순번이면 문제로)', () => {
  const { bySeq, problems } = parseDispatch(['당착', '21 : 오출고 테스트 같이 상차', '20, 21 : 11TX1 (부산 - 테스트A)', '9 : 아무 메모'], '2026-11-13')
  expect(bySeq.get(20)).toMatchObject({ vehicles: '11T×1', note: '부산 - 테스트A · 21번 오출고 테스트 같이 상차' })
  expect(bySeq.get(21)).toBe(bySeq.get(20))
  expect(problems).toEqual(['읽지 못한 줄: 9 : 아무 메모'])
})

test('2026-11-16 형식: TON·X 앞 띄어쓰기, 달 없는 도착일, 차량 사이·뒤 괄호 여러 개', () => {
  const { bySeq, problems } = parseDispatch([
    '당착',
    '2,18 : 5TON X1',
    '17일 도착',
    '3 : 1TON X1 (광양-테스트B)',
    '7,8 : TR X1 (W2550), 11TON X4',
    '17 : 11TON X1 (인바)',
    '19 : 25TON X6, 11TON X2 (체인)',
    '20 : TR X1 (W3550)(앙카)',
    '31 : 25 TON X1',
  ], '2026-11-16')
  expect(problems).toEqual([])
  expect(bySeq.get(2)).toMatchObject({ arrive: null, vehicles: '5T×1' })
  expect(bySeq.get(3)).toMatchObject({ arrive: '2026-11-17', vehicles: '1T×1', note: '광양-테스트B' })
  expect(bySeq.get(8)).toMatchObject({ vehicles: 'TR×1 · 11T×4', note: 'W2550' })
  expect(bySeq.get(17)).toMatchObject({ invar: true, note: null })
  expect(bySeq.get(19)).toMatchObject({ vehicles: '25T×6 · 11T×2', note: null })
  expect(bySeq.get(20)).toMatchObject({ vehicles: 'TR×1', note: 'W3550' })
  expect(bySeq.get(31)?.vehicles).toBe('25T×1')
})
test('달 없는 도착일이 기준일보다 작으면 다음 달(해 넘김 포함)', () => {
  expect(parseDispatch(['2일 도착', '1 : 1TX1'], '2026-11-30').bySeq.get(1)?.arrive).toBe('2026-12-02')
  expect(parseDispatch(['2일 도착', '1 : 1TX1'], '2026-12-31').bySeq.get(1)?.arrive).toBe('2027-01-02')
})

test("2026-12 형식: '12/24 (목) 도착'·'12/19 (토착)' 머리줄, 자재만 쓴 머리줄은 도착일을 이어받는다", () => {
  const { bySeq, problems } = parseDispatch([
    '당착',
    '12 : 1T X1',
    '12/19 (토착)',
    '3 : 11T X1',
    '12/24 (목) 도착',
    '1 : 8T X1 (부산 - 테스트A)',
    '인바',
    '14, 15 : 8T X1 (09시)',
    '12/25(금) 도착',
    '20 : 5T X1',
    '합판 / 인바',
    '13 : 11T X6 / 11T X10 (합판 테스트공단)',
    '16 : 11T X2 (13시)',
  ], '2026-12-18')
  expect(problems).toEqual([])
  expect(bySeq.get(12)).toMatchObject({ arrive: null, invar: false })
  expect(bySeq.get(3)?.arrive).toBe('2026-12-19')
  expect(bySeq.get(1)).toMatchObject({ arrive: '2026-12-24', invar: false })
  expect(bySeq.get(14)).toMatchObject({ arrive: '2026-12-24', invar: true, note: '09시' })
  expect(bySeq.get(20)).toMatchObject({ arrive: '2026-12-25', invar: false })
  expect(bySeq.get(13)).toMatchObject({ arrive: '2026-12-25', invar: false, vehicles: '11T×6 · 11T×10', note: '합판 테스트공단' })
  expect(bySeq.get(16)).toMatchObject({ arrive: '2026-12-25', invar: true })
})
test("'1/2 (토) 도착'도 해를 넘긴다. 없는 날짜는 문제로 남긴다", () => {
  expect(parseDispatch(['1/2 (토) 도착', '1 : 1TX1'], '2026-12-31').bySeq.get(1)?.arrive).toBe('2027-01-02')
  expect(parseDispatch(['13/40 도착', '1 : 1TX1'], '2026-12-31').problems).toEqual(['읽지 못한 줄: 13/40 도착'])
})
test('차량 뒤에 붙은 글은 비고로', () => {
  const { bySeq, problems } = parseDispatch(['당착', '14 : 25T X7 (06시 테스트) 금일상차', '20, 37 : TR X1 22톤 사이즈 없음', '4 : 11TON X1 (13시) - 20일 상차'], '2026-12-18')
  expect(problems).toEqual([])
  expect(bySeq.get(14)).toMatchObject({ vehicles: '25T×7', note: '06시 테스트 · 금일상차' })
  expect(bySeq.get(37)).toMatchObject({ vehicles: 'TR×1', note: '22톤 사이즈 없음' })
  expect(bySeq.get(4)).toMatchObject({ vehicles: '11T×1', note: '13시 · 20일 상차' })
})
