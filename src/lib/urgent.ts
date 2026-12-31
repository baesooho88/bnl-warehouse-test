/** 입고 비고에 '긴급'이 적혀 있으면 긴급건(실제 파일에서 긴급건은 이렇게 표시됨) */
export const isUrgent = (note: string | null) => note?.includes('긴급') ?? false

type Inspected = { inspectedDate: string | null; raw: Record<string, string> }

/** 출하요청서 '입고 검수 일자'에 날짜 대신 적힌 말 그대로('검수대기', '잔량 전량', '회차' 등). 날짜거나 비었거나 '-'면 null */
export const inspectNote = (x: Inspected) => {
  const t = x.inspectedDate ? '' : (x.raw['입고검수일자'] ?? '').replace(/\s+/g, ' ').trim()
  return t && t !== '-' ? t : null
}

/** 그 말이 '…대기'면 검사가 필요한 건 */
export const needsInspection = (x: Inspected) => inspectNote(x)?.includes('대기') ?? false
