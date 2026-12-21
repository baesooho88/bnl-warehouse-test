import { expect, test } from 'vitest'
import { fileDate, latestYearDirs } from '../agent/rules'

const now = new Date(2026, 11, 21)

test.each([
  ['북항', '북항보세운송현황(2026.12.22).xlsx', '2026-12-22'],
  ['북항', '북항보세운송현황(2026.12.4)Rev.1.xlsx', '2026-12-04'],
  ['북항', '북항보세운송현황(2026.12.22).xlsx'.normalize('NFD'), '2026-12-22'],
  ['신항', '신항보세운송현황(2026.12.1) REV.1.xlsx', '2026-12-01'],
  ['신항', '입항예정리스트 2026.xls', null],
  ['신항', '북항보세운송현황(2026.12.22).xlsx', null],
  ['LCL', 'LCL 항공 보세운송현황(2026.12.21).xlsx', '2026-12-21'],
  ['LCL', '~$LCL 항공 보세운송현황(2026.12.9).xlsx', null],
  ['출고', '12.21 한화오션 일일출하요청서.xlsx', '2026-12-21'],
  ['출고', '12.21 한화오션 일일출하요청서(편집).xlsx', null],
  ['배차', '12.17 한화오션 일일출하요청서(편집).xlsx', '2026-12-17'],
  ['배차', '12.18 한화오션 일일출하요청서 편집.xlsx', '2026-12-18'],
  ['배차', '12.18 한화오션 일일출하요청서.xlsx', null],
  ['RI', 'RI 준비자재(2026.12.01).xlsx', '2026-12-01'],
  ['재고', '12.18.xlsx', '2026-12-18'],
  ['재고', '12.18 Location.xlsx', null],
  ['재고', '13.40.xlsx', null],
] as const)('%s: %s → %s', (key, name, want) => expect(fileDate(key, name, now)).toBe(want))

test('연말에 만든 1.4 파일은 내년', () => expect(fileDate('재고', '1.4.xlsx', new Date(2026, 11, 31))).toBe('2027-01-04'))

test('연도 폴더는 최근 두 해', () => {
  expect(latestYearDirs(['자료(2025)', '자료(2026)', '자료(2020)', '기타'])).toEqual(['자료(2026)', '자료(2025)'])
  expect(latestYearDirs(['기타'])).toEqual([])
})
