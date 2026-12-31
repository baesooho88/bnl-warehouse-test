import type { SupabaseClient } from '@supabase/supabase-js'
import type { StockItem } from '../parsers/stock'

type Row = {
  idx: number; base_date: string; bl: string; item: string | null; box: string | null; qty: number | null; weight_kg: number | null; cbm: number | null
  location: string | null; in_date: string | null; in_no: string | null; po: string | null; project: string | null
  customs_no: string | null; cargo_no: string | null; note: string | null
}

/** 재고 전체를 새 파일 내용으로 교체(관리자 전용, 서버 함수 한 번 = 한 트랜잭션) */
export async function saveStock(client: SupabaseClient, date: string, items: StockItem[]): Promise<void> {
  const rows: Row[] = items.map((x) => ({
    idx: x.idx, base_date: date, bl: x.bl, item: x.item, box: x.box, qty: x.qty, weight_kg: x.weightKg, cbm: x.cbm, location: x.location,
    in_date: x.inDate, in_no: x.inNo, po: x.po, project: x.project, customs_no: x.customsNo, cargo_no: x.cargoNo, note: x.note,
  }))
  const { error } = await client.rpc('replace_stock', { rows })
  if (error) throw new Error(error.message)
}

/** 재고 전체와 기준일. shortcut: 한 번에 다 읽어 휴대폰에서 거른다(파일 하나 1~2천 줄 기준), 수만 줄이 되면 서버 검색으로 */
export async function fetchStock(client: SupabaseClient): Promise<{ date: string | null; items: StockItem[] }> {
  const items: StockItem[] = []
  let date: string | null = null
  for (let from = 0; ; from += 1000) { // PostgREST 기본 최대 1000줄씩
    const { data, error } = await client.from('stock_items').select('*').order('idx').range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const r of data as Row[]) {
      date = r.base_date
      items.push({
        idx: r.idx, bl: r.bl, item: r.item, box: r.box, qty: r.qty, weightKg: r.weight_kg, cbm: r.cbm, location: r.location,
        inDate: r.in_date, inNo: r.in_no, po: r.po, project: r.project, customsNo: r.customs_no, cargoNo: r.cargo_no, note: r.note,
      })
    }
    if (data.length < 1000) return { date, items }
  }
}

/** 저장 현황용: 재고 기준일과 건수(없으면 null) */
export async function stockSummary(client: SupabaseClient): Promise<{ date: string; count: number } | null> {
  const { data, count, error } = await client.from('stock_items').select('base_date', { count: 'exact' }).limit(1)
  if (error) throw new Error(error.message)
  const date = (data as { base_date: string }[])[0]?.base_date
  return date ? { date, count: count ?? 0 } : null
}

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '').toUpperCase()

/** 공백·대소문자 무시, B/L·품명·PO·Project·Location·BOX·입고번호·수입신고번호·화물관리번호 중 하나라도 들어 있으면 */
export function searchStock(items: StockItem[], query: string): StockItem[] {
  const q = squash(query)
  if (!q) return []
  return items.filter((x) => [x.bl, x.item, x.po, x.project, x.location, x.box, x.inNo, x.customsNo, x.cargoNo].some((f) => squash(f).includes(q)))
}

export interface StockBl { bl: string; item: string | null; project: string | null; location: string | null; qty: number }

/** B/L 끝자리가 맞는 재고를 B/L마다 하나로. qty는 서버의 add_ri와 같은 셈(합계를 올림, 없으면 1) */
export function stockByEnd(items: StockItem[], end: string): StockBl[] {
  const q = squash(end)
  if (!q) return []
  const join = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean))].join(', ') || null
  const hits = items.filter((x) => squash(x.bl).endsWith(q))
  return [...new Set(hits.map((x) => x.bl))].map((bl) => {
    const own = hits.filter((x) => x.bl === bl)
    return { bl, item: join(own.map((x) => x.item)), project: join(own.map((x) => x.project)), location: join(own.map((x) => x.location)), qty: Math.max(1, Math.ceil(own.reduce((s, x) => s + (x.qty ?? 0), 0))) }
  })
}
