import * as XLSX from 'xlsx'
import { portOfKind, type Inbound, type Outbound, type ParseResult } from '../domain/types'
import { DISPATCH_HEAD, parseDispatch } from './dispatch'
import { detectKind, findHeaderRow, sheetBaseDate, sheetToGrid } from './grid'
import { parseInboundSheet } from './inbound'
import { parseOutboundSheet } from './outbound'

/** 파일 하나를 끝까지 해석한다. 파서 예외는 잡지 않는다 — 그 파일 전체를 반영하지 않기 위해. */
export function parseWorkbook(data: ArrayBuffer | Uint8Array, fileName: string, now: Date): ParseResult {
  const wb = XLSX.read(data) // cellDates 미사용: 날짜를 시간대와 무관한 시리얼로 받는다
  const result: ParseResult = { fileName, inbound: [], outbound: [], sheets: [] }
  let dispatch: { sheetName: string; lines: string[] } | null = null

  // 연말에 1월 시트는 내년으로 읽지만, 뒤에 12월 같은 시트가 이어지면 올해 초부터 쌓인 파일이다
  const dateOf = (i: number) => {
    const d = sheetBaseDate(wb.SheetNames[i], now)
    const year = now.getFullYear()
    if (!d || +d.slice(0, 4) <= year) return d
    return wb.SheetNames.slice(i + 1).some((n) => (sheetBaseDate(n, now) ?? d) < d) ? `${year}${d.slice(4)}` : d
  }

  for (const [i, sheetName] of wb.SheetNames.entries()) {
    const grid = sheetToGrid(wb.Sheets[sheetName])
    const kind = detectKind(grid)
    const baseDate = dateOf(i)
    const skip = (message: string) => result.sheets.push({ kind, sheetName, baseDate, status: 'skipped', count: 0, message })

    if (!kind) {
      const lines = grid.map((row) => row.filter((v) => v !== null).join(' '))
      // 탭 이름이 '배차'가 아니어도(예: 'Sheet1') 첫 줄이 '당착'·'17일 도착' 같은 머리줄이면 배차표
      if (sheetName.includes('배차') || DISPATCH_HEAD.test(lines.find((l) => l.trim())?.trim() ?? '-')) {
        dispatch = { sheetName, lines }
        continue
      }
    }
    if (!kind) { skip('알 수 없는 양식'); continue }
    // LCL 파일의 '예정분' 시트는 날짜가 정해지지 않은 건이라 반영하지 않는다(날짜 시트로 옮겨지면 그때 보임)
    if (!baseDate && kind === '입고-LCL' && sheetName.includes('예정')) { result.sheets.push({ kind, sheetName, baseDate, status: 'skipped', count: 0 }); continue }
    if (!baseDate) { skip('시트 이름에서 날짜를 읽지 못함'); continue }
    if (findHeaderRow(grid) < 0) { skip('열 이름 줄을 못 찾음'); continue }

    if (kind === '출고') {
      // 같은 날짜 시트(예: '11.10'과 '11.10 (인바)')는 이어 붙이되, 복사한 탭('12.30 (2)')의 똑같은 건은 버린다. 복사본은 순번·센터가 비기도 해서 빼고 견준다
      const before = result.outbound.filter((x) => x.baseDate === baseDate)
      const body = (x: Outbound) => JSON.stringify({ ...x, id: '', seq: null, center: null })
      const seen = new Set(before.map(body))
      const list = parseOutboundSheet(grid, baseDate, now).filter((x) => !seen.has(body(x)))
        .map((x, n) => ({ ...x, id: `출고|${baseDate}|${before.length + n}` }))
      result.outbound.push(...list)
      result.sheets.push({ kind, sheetName, baseDate, status: 'ok', count: list.length })
    } else {
      const port = portOfKind(kind)
      // 탭을 복사하면 '12.22 (2)'처럼 같은 날짜 시트가 생긴다: 아직 안 고친 똑같은 건은 버리고 id 번호를 이어 간다
      const before = result.inbound.filter((x) => x.port === port && x.baseDate === baseDate)
      const body = (x: Inbound) => JSON.stringify({ ...x, id: '', truck: null })
      const seen = new Set(before.map(body))
      const list = parseInboundSheet(grid, port, baseDate, now, wb.Sheets[sheetName]['!merges']).filter((x) => !seen.has(body(x)))
        .map((x, n) => ({ ...x, id: `${port}|${baseDate}|${before.length + n}`, ...(x.truck && { truck: `${sheetName}:${x.truck}` }) }))
      result.inbound.push(...list)
      result.sheets.push({ kind, sheetName, baseDate, status: 'ok', count: list.length })
    }
  }
  if (dispatch) {
    result.dispatchLines = dispatch
    attachDispatch(result, dispatch.sheetName, dispatch.lines)
  }
  return result
}

/** 배차 시트에는 날짜가 없다: 파일의 가장 최근 출고 날짜 것으로 본다. 배차에 없는 건은 이미 나간 당착(차량 없음). */
export function attachDispatch(result: ParseResult, sheetName: string, lines: string[]) {
  const baseDate = result.outbound.map((o) => o.baseDate).sort().at(-1)
  if (!baseDate) return
  const day = result.outbound.filter((o) => o.baseDate === baseDate)
  const { bySeq, problems } = parseDispatch(lines, baseDate)
  for (const o of day) o.dispatch = (o.seq !== null && bySeq.get(o.seq)) || { line: 0, arrive: null, vehicles: '', note: null, invar: false }
  const seqs = new Set(day.map((o) => o.seq))
  for (const s of bySeq.keys()) if (!seqs.has(s)) problems.push(`순번 ${s} 출고에 없음`)
  const count = day.filter((o) => o.dispatch!.vehicles).length
  result.sheets.push({ kind: null, sheetName, baseDate, status: 'ok', count, message: problems.join(', ') || undefined })
}
