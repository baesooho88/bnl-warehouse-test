import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { parseWorkbook } from '../src/parsers/workbook'

// 실제 LCL 파일과 같은 모양(가짜 값): 제목, 날짜, 열 이름, 화물차·항공·역보세 건, 차량 칸 병합, 빈 줄, '예정분' 시트
const H = ['입항일', '선    명', 'B/L NO. 및 적출국', '품   명', '수량', ' 중량 ', ' 용적 ', '호 선', 'P.O NO.', '부두 및 창고', '구분', '도착지', '차량', '비   고']
const TITLE = '일일보세운송현황 (LCL / 항공 / 역보세운송/내국화물)'
const book = () => {
  const day = XLSX.utils.aoa_to_sheet([
    [TITLE], ['2026.12.3'], H,
    ['12월 01일', 'TEST1', 'TESTLCL001', '테스트 경보장치', '1', ' 47.00 ', ' 0.326 ', 'P043', '4000000001', '테스트익스프레스', '항공', 'BNL', '1TX1', null],
    ['12월 02일', 'TEST2', 'TESTLCL002', '테스트 부품', '1', ' 211.00 ', ' 1.250 ', '4516', '4000000002', '테스트익스프레스', '항공', 'BNL', null, null],
    ['06월 21일', 'TEST3', 'TESTLCL003', '테스트 밸브', '9', ' 23,106.00 ', ' 28.518 ', '6067', 'O.F.E', '테스트터미널', '역보세', 'BNL', '5TX1\n25TX1', '역보세 / 5,6번'],
    ['05월 18일', 'TEST4', 'TESTLCL004', '테스트 판재', '9', ' 2,538.47 ', ' 3.456 ', '2587', '4000000003', 'TOT', 'TOT', 'BNL', '4대', null],
    [null, null, null, null, null, null, null, null, null, null, null, 'BNL', null, null],
  ])
  day['!merges'] = [{ s: { r: 3, c: 12 }, e: { r: 4, c: 12 } }] // 두 건이 한 차(1T)를 같이 탐
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, day, '12.3')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[TITLE], [null], H, ['12월 06일', null, 'TESTLCL009', '예정 건', null, null, null, '2615', '4000000009', '테스트', 'LCL', 'BNL', null, null]]), '예정분 (3)')
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
}

test('LCL 파일: 날짜 시트만 입고-LCL로, 구분·차량을 읽고, 예정분은 조용히 건너뛴다', () => {
  const r = parseWorkbook(book(), 'LCL 항공 보세운송현황(2026.12.3).xlsx', new Date(2026, 11, 3))
  expect(r.sheets.map((s) => [s.sheetName, s.kind, s.status, s.message])).toEqual([
    ['12.3', '입고-LCL', 'ok', undefined],
    ['예정분 (3)', '입고-LCL', 'skipped', undefined],
  ])
  expect(r.inbound.map((x) => [x.port, x.baseDate, x.bl, x.cargo, x.vehicles, x.containers.length])).toEqual([
    ['LCL', '2026-12-03', 'TESTLCL001', '항공', '1T×1', 0],
    ['LCL', '2026-12-03', 'TESTLCL002', '항공', '1T×1', 0],
    ['LCL', '2026-12-03', 'TESTLCL003', '역보세', '5T×1 · 25T×1', 0],
    ['LCL', '2026-12-03', 'TESTLCL004', 'TOT', '4대', 0],
  ])
  expect(r.inbound.map((x) => x.truck)).toEqual(['12.3:4', '12.3:4', null, null]) // 병합된 차량 칸만 같은 차
  expect(r.inbound[2]).toMatchObject({ item: '테스트 밸브', qty: 9, weightKg: 23106, hull: '6067', arrivalDate: '2026-06-21', note: '역보세 / 5,6번' })
})
