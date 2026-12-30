import * as XLSX from 'xlsx'
import { describe, expect, test } from 'vitest'
import { parseWorkbook } from '../src/parsers/workbook'
import { fixtureBytes, readFixture } from './helpers/fixtures'

const now = new Date(2026, 10, 5)
const toBytes = (wb: XLSX.WorkBook) => new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))

describe('parseWorkbook', () => {
  test('신항: 누적 파일의 4개 시트가 모두 하루치로', () => {
    const r = parseWorkbook(fixtureBytes('sinhang'), 'sinhang.xlsx', now)
    expect(r.sheets.map((s) => [s.status, s.kind, s.baseDate])).toEqual([
      ['ok', '입고-신항', '2026-11-02'], ['ok', '입고-신항', '2026-11-03'],
      ['ok', '입고-신항', '2026-11-04'], ['ok', '입고-신항', '2026-11-05'],
    ])
    expect(r.inbound).toHaveLength(7)
    expect(r.outbound).toEqual([])
  })

  test('출고: 각 건의 기준일은 시트 날짜', () => {
    const r = parseWorkbook(fixtureBytes('outbound'), 'outbound.xlsx', now)
    expect(r.sheets.every((s) => s.status === 'ok' && s.kind === '출고')).toBe(true)
    const bySheet = new Map(r.sheets.map((s) => [s.baseDate, s.count]))
    for (const [date, count] of bySheet) expect(r.outbound.filter((o) => o.baseDate === date)).toHaveLength(count)
  })

  test('북항: 시트 안의 2025 오타와 무관하게 2026', () => {
    const r = parseWorkbook(fixtureBytes('bukhang'), 'bukhang.xlsx', now)
    expect(r.inbound.length).toBeGreaterThan(0)
    expect(r.inbound.every((x) => x.baseDate.startsWith('2026-'))).toBe(true)
  })

  test('모르는 양식 시트는 건너뛴다', () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['아무 제목']]), '11.5')
    const r = parseWorkbook(toBytes(wb), 'x.xlsx', now)
    expect(r.sheets[0]).toMatchObject({ status: 'skipped', message: '알 수 없는 양식', count: 0 })
    expect(r.inbound).toEqual([])
    expect(r.outbound).toEqual([])
  })

  test('날짜가 아닌 시트 이름은 그 시트만 건너뛴다', () => {
    const wb = readFixture('sinhang')
    XLSX.utils.book_append_sheet(wb, wb.Sheets['11.5'], 'Sheet1')
    const r = parseWorkbook(toBytes(wb), 'x.xlsx', now)
    expect(r.sheets.filter((s) => s.status === 'ok')).toHaveLength(4)
    expect(r.sheets.find((s) => s.sheetName === 'Sheet1')).toMatchObject({ status: 'skipped', message: '시트 이름에서 날짜를 읽지 못함' })
  })

  test('열 이름 줄이 없으면 그 시트만 건너뛴다', () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['일일출하요청서'], ['x']]), '11.5')
    expect(parseWorkbook(toBytes(wb), 'x.xlsx', now).sheets[0]).toMatchObject({ status: 'skipped', message: '열 이름 줄을 못 찾음' })
  })
})

// 2026-11 이후 양식: 열 이름이 짧아지고, 특수 자재는 같은 날짜의 '(인바)' 시트로 따로 온다
const newFormatSheet = (rows: (string | number)[][]) => XLSX.utils.aoa_to_sheet([
  ['일일출하요청서'],
  [null, '11/10', null, null, null, null, null, null, null, null, null, '당일착(도착일):', null, '11/10'],
  [null, '센터', '입하', 'BL No', '호선', 'PO', '품명', '수량', '중량', '용적', 'BOX NO', '도착지', '입문', 'MEMO', '검수', '신청자명', '도착', 'Location'],
  ...rows.map((r) => [r[0], 'BNL', '2026-10-01', `BL${r[0]}`, '1234', 'PO1', r[1], '1/2', '100', '1', 'B1', r[2], r[3], '', '-', '테스트', r[4], 'LOC']),
])

describe('새 양식(2026-11~)', () => {
  test('짧아진 열 이름도 읽는다: 도착지·입문·도착·수량', () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, newFormatSheet([[1, '품목A', '테스트도착지', '09시', '2026-11-11']]), '11.10')
    const [o] = parseWorkbook(toBytes(wb), 'x.xlsx', now).outbound
    expect(o).toMatchObject({ seq: 1, destination: '테스트도착지', gateTime: '09시', arriveDate: '2026-11-11', qtyText: '1/2', sameDay: false })
  })
  test("'11.10 (인바)' 시트도 11.10으로 읽고, 같은 날짜 시트끼리 id가 겹치지 않는다", () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, newFormatSheet([[1, '품목A', '가', '09시', '2026-11-11'], [2, '품목B', '가', '10시', '2026-11-11']]), '11.10')
    XLSX.utils.book_append_sheet(wb, newFormatSheet([[21, 'INVAR PLATE', '나', '09시', '2026-11-11']]), '11.10 (인바)')
    const r = parseWorkbook(toBytes(wb), 'x.xlsx', now)
    expect(r.sheets.map((s) => [s.status, s.baseDate])).toEqual([['ok', '2026-11-10'], ['ok', '2026-11-10']])
    expect(r.outbound.map((o) => o.seq)).toEqual([1, 2, 21])
    expect(new Set(r.outbound.map((o) => o.id)).size).toBe(3)
  })
})

describe('배차 시트', () => {
  const book = (dispatchLines: string[], tab = '배차') => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, newFormatSheet([[1, '품목A', '가', '09시', '2026-11-11']]), '11.9')
    XLSX.utils.book_append_sheet(wb, newFormatSheet([[1, '품목A', '가', '09시', '2026-11-11'], [2, '품목B', '가', '10시', '2026-11-11'], [3, '품목C', '나', '11시', '2026-11-10']]), '11.10')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(dispatchLines.map((l) => [l])), tab)
    return parseWorkbook(toBytes(wb), 'x.xlsx', now)
  }
  test('가장 최근 날짜 출고에만 붙이고, 배차에 없는 건은 당착·차량 없음', () => {
    const r = book(['11월 11일 도착', '1, 2 : 11TX1 (09시)'])
    const d10 = r.outbound.filter((o) => o.baseDate === '2026-11-10')
    expect(d10.map((o) => [o.seq, o.dispatch?.vehicles, o.dispatch?.arrive])).toEqual([[1, '11T×1', '2026-11-11'], [2, '11T×1', '2026-11-11'], [3, '', null]])
    expect(r.outbound.filter((o) => o.baseDate === '2026-11-09').every((o) => o.dispatch === undefined)).toBe(true)
    expect(r.sheets.at(-1)).toMatchObject({ sheetName: '배차', kind: null, status: 'ok', baseDate: '2026-11-10', count: 2 })
  })
  test('출고에 없는 순번·읽지 못한 줄은 메시지로', () => {
    const r = book(['당착', '1 : 1TX1', '9 : 5TX1', '???'])
    expect(r.sheets.at(-1)?.message).toBe('읽지 못한 줄: ???, 순번 9 출고에 없음')
  })
  test("탭 이름이 'Sheet1'이어도 첫 줄이 머리줄이면 배차표로 읽는다", () => {
    expect(book(['17일 도착', '1 : 5TON X1'], 'Sheet1').sheets.at(-1)).toMatchObject({ sheetName: 'Sheet1', count: 1 })
    expect(book(['176X127'], 'Sheet1').sheets.at(-1)).toMatchObject({ sheetName: 'Sheet1', status: 'skipped' })
  })
})

test("검수 칸의 '대기' 원문은 raw에 남아 검사필요로 이어진다", async () => {
  const { needsInspection } = await import('../src/lib/urgent')
  const wb = XLSX.utils.book_new()
  const ws = newFormatSheet([[1, '품목A', '가', '09시', '2026-11-11']])
  XLSX.utils.sheet_add_aoa(ws, [['검수대기']], { origin: 'O4' })
  XLSX.utils.book_append_sheet(wb, ws, '11.10')
  const [o] = parseWorkbook(toBytes(wb), 'x.xlsx', now).outbound
  expect(needsInspection(o)).toBe(true)
})

test('연말: 뒤에 다른 달 시트가 이어지는 1월 시트는 올해, 맨 뒤의 1월 시트는 내년', () => {
  const dates = (names: string[]) => {
    const wb = XLSX.utils.book_new()
    for (const n of names) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['x']]), n)
    return parseWorkbook(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), 'a.xlsx', new Date(2026, 11, 31)).sheets.map((s) => s.baseDate)
  }
  expect(dates(['1.5', '1.6', '12.7'])).toEqual(['2026-01-05', '2026-01-06', '2026-12-07'])
  expect(dates(['12.30', '12.31', '1.4', '1.5'])).toEqual(['2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05'])
})

test("입고: 탭을 복사한 '11.5 (2)'가 있어도 번호가 겹치지 않고, 똑같은 건은 한 번만, 다른 건은 남긴다", () => {
  const plain = parseWorkbook(fixtureBytes('sinhang'), 'sinhang.xlsx', now).inbound
  const wb = readFixture('sinhang')
  XLSX.utils.book_append_sheet(wb, wb.Sheets['11.5'], '11.5 (2)')
  expect(parseWorkbook(toBytes(wb), 'x.xlsx', now).inbound).toEqual(plain)

  XLSX.utils.book_append_sheet(wb, wb.Sheets['11.4'], '11.5 (3)') // 내용이 다른 탭
  XLSX.utils.book_append_sheet(wb, wb.Sheets['11.3'], '11.5 (4)')
  const { inbound } = parseWorkbook(toBytes(wb), 'x.xlsx', now)
  expect(inbound.length).toBeGreaterThan(plain.length)
  expect(new Set(inbound.map((x) => x.id)).size).toBe(inbound.length)
  expect(inbound.slice(0, plain.length)).toEqual(plain) // 원래 건의 번호는 그대로
})

test("출고: 탭을 복사한 '11.5 (2)'의 똑같은 건은 순번이 비어도 한 번만, 다른 건은 남긴다", () => {
  const head = [null, '센터', 'BL NO', '품명', '수량', '중량', '도착지']
  const a = [1, 'BNL', 'TESTBL1', '펌프', '1/1', 10, '테스트A']
  const b = [2, 'BNL', 'TESTBL2', '밸브', '1/1', 20, '테스트A']
  const wb = XLSX.utils.book_new()
  const add = (name: string, rows: unknown[][]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['일일출하요청서'], head, ...rows]), name)
  add('11.5', [a, b, b]) // 한 탭 안에서 겹친 건은 그대로 둔다
  add('11.5 (2)', [a, [null, null, ...b.slice(2)], [2, 'BNL', 'TESTBL2', '밸브', '1/2', 20, '테스트A']])
  const { outbound } = parseWorkbook(toBytes(wb), 'x.xlsx', now)
  expect(outbound.map((x) => [x.id.split('|')[2], x.bl, x.qtyText])).toEqual([['0', 'TESTBL1', '1/1'], ['1', 'TESTBL2', '1/1'], ['2', 'TESTBL2', '1/1'], ['3', 'TESTBL2', '1/2']])
})
