import type { Range } from 'xlsx'
import type { CellValue, Inbound, Port } from '../domain/types'
import { formatVehicles } from './dispatch'
import { findHeaderRow, headerIndex } from './grid'
import { rowReader } from './rowReader'

/** merges: 시트의 병합 범위. LCL에서 차량 칸이 여러 줄로 병합된 B/L들은 같은 차(truck = 병합이 시작하는 줄 번호) */
export function parseInboundSheet(grid: CellValue[][], port: Port, baseDate: string, now: Date, merges: Range[] = []): Inbound[] {
  const h = findHeaderRow(grid)
  if (h < 0) return []
  const read = rowReader(grid[h], now)
  const result: Inbound[] = []
  const vehicleCol = headerIndex(grid[h]).get('차량') ?? -1
  const truckOf = (r: number) => {
    const m = merges.find((m) => m.s.c <= vehicleCol && vehicleCol <= m.e.c && m.s.r <= r && r <= m.e.r && m.s.r < m.e.r)
    return m ? String(m.s.r + 1) : null
  }

  for (const [i, row] of grid.slice(h + 1).entries()) {
    const r = read(row)
    const bl = r.text(['B/LNO.', 'B/LNO.및적출국'])
    const item = r.text(['품명'])
    const contNo = r.text(["CONT'RNO."])
    const container = contNo ? { no: contNo, type: r.text(['구분']) } : null
    const note = r.text(['비고'])
    const prev = result[result.length - 1]

    if (!bl && !item) {
      // 병합되지 않은 컨테이너 전용 행 → 직전 건에 붙인다 (신항 11.3 사례)
      if (container && prev) appendTo(prev, container, note)
      continue
    }
    if (prev && bl === prev.bl && item === prev.item) {
      appendTo(prev, container, note)
      continue
    }
    const vehicles = port === 'LCL' ? formatVehicles(r.text(['차량'])) : null
    result.push({
      id: `${port}|${baseDate}|${result.length}`,
      port,
      baseDate,
      arrivalDate: r.date('입항일', ['입항일'], baseDate),
      vessel: r.text(['선명', '선(기)명']),
      bl: bl ?? '',
      item,
      qty: r.num('수량', ['수량']),
      weightKg: r.num('중량', ['중량']),
      cbm: r.num('용적', ['용적']),
      hull: r.text(['호선']),
      po: r.text(['P.ONO.']),
      terminal: r.text(['부두및창고']),
      containers: container ? [container] : [],
      destination: r.text(['도착지']),
      note,
      ...(port === 'LCL' && { cargo: r.text(['구분']), vehicles, truck: vehicles && truckOf(h + 1 + i) }),
      raw: r.raw,
    })
  }
  return result
}

function appendTo(target: Inbound, container: Inbound['containers'][number] | null, note: string | null) {
  if (container) target.containers.push(container)
  if (note && !(target.note ?? '').includes(note)) target.note = target.note ? `${target.note} / ${note}` : note
}
