import { nameDate } from '../src/parsers/cells'

/** 처리 순서. 배차는 저장된 출고에 붙으므로 출고 다음이다. */
export const FOLDERS = ['북항', '신항', 'LCL', '출고', '배차', 'RI', '재고'] as const
export type FolderKey = (typeof FOLDERS)[number]

/** 파일에 지난 날짜까지 들어 있거나(보세운송·출고) 서버에 하나만 남는(재고) 종류: 옛 파일이 새 자료를 덮지 않게 최신만 올린다 */
export const LATEST_ONLY: ReadonlySet<FolderKey> = new Set(['북항', '신항', 'LCL', '출고', '재고'])

// 공백을 뺀 대문자 이름과 비교한다. 날짜 숫자는 앞에서부터 (연), 월, 일
const REV = '(?:REV\\.?\\d+)?\\.XLSX$'
const full = (head: string) => new RegExp(`^${head}\\((\\d{4})\\.(\\d{1,2})\\.(\\d{1,2})\\)${REV}`)
const short = (tail: string) => new RegExp(`^(\\d{1,2})\\.(\\d{1,2})${tail}`)
const NAMES: Record<FolderKey, RegExp> = {
  북항: full('북항보세운송현황'),
  신항: full('신항보세운송현황'),
  LCL: full('LCL항공보세운송현황'),
  출고: short(`한화오션일일출하요청서${REV}`),
  배차: short(`한화오션일일출하요청서\\(?편집\\)?${REV}`),
  RI: full('RI준비자재'),
  재고: short('\\.XLSX$'),
}

/** 받는 파일이면 이름의 날짜, 아니면 null(엑셀 임시 파일 '~$…', 다른 문서). saved = 파일이 저장된 때: 연도 없는 이름의 연도를 정한다. */
export function fileDate(key: FolderKey, name: string, saved: Date): string | null {
  const m = name.normalize('NFC').replace(/\s+/g, '').toUpperCase().match(NAMES[key])
  if (!m) return null
  const [year, month, day] = m.length === 4 ? [m[1], +m[2], +m[3]] : [null, +m[1], +m[2]]
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return year ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : nameDate(month, day, saved)
}

/** '…(2025)', '…(2026)' 폴더 중 최근 두 해: 내년 폴더를 미리 만들어도 올해 파일을 놓치지 않는다 */
export function latestYearDirs(names: string[]): string[] {
  const year = (n: string) => +(n.match(/\((\d{4})\)\s*$/)?.[1] ?? 0)
  return names.filter(year).sort((a, b) => year(b) - year(a)).slice(0, 2)
}
