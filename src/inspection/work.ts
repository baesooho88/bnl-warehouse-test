import type { SupabaseClient } from '@supabase/supabase-js'
import type { RiItem } from '../parsers/ri'
import { STEPS } from './progress'
import { fetchRi, fetchRiByBl, latestRiDate } from './ri'

/** 하루 동안 B/L 하나에 한 작업. counts = 그날 늘어난 박스 수 [해체, 검사, 재포장], 되돌렸으면 음수 */
export interface RiWork { bl: string; counts: [number, number, number] }

/** 단계마다 그날 작업한 B/L 수와 박스 수 */
export const workSums = (work: RiWork[]) => STEPS.map((_, i) => {
  const done = work.filter((w) => w.counts[i] > 0)
  return { bls: done.length, boxes: done.reduce((s, w) => s + w.counts[i], 0) }
})

export interface WorkLine { bl: string; hull: string | null; item: string | null; boxes: number }

/** 그날 한 단계를 한 B/L 목록(호선 순). 같은 B/L 여러 줄의 호선·품명은 모은다. rows = 작업한 B/L들의 작업표 줄 */
export function workLines(work: RiWork[], step: number, rows: RiItem[]): WorkLine[] {
  const join = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean))].join(', ') || null
  return work.filter((w) => w.counts[step] > 0).map((w) => {
    const own = rows.filter((x) => x.bl === w.bl)
    return { bl: w.bl, hull: join(own.map((x) => x.hull)), item: join(own.map((x) => x.item?.replace(/\s+/g, ' ').trim() ?? null)), boxes: w.counts[step] }
  }).sort((a, b) => (a.hull ?? '\uffff').localeCompare(b.hull ?? '\uffff', 'ko', { numeric: true }))
}

/** 업무보고에 붙여 넣을 글 */
export const workText = (title: string, lines: WorkLine[]) =>
  [`${title} ${lines.length}건 (${lines.reduce((s, x) => s + x.boxes, 0)}박스)`,
    ...lines.map((x) => `- ${[x.hull && `호선 ${x.hull}`, x.item, x.bl, `${x.boxes}박스`].filter(Boolean).join(' / ')}`)].join('\n')

/**
 * 그날 화면에 보일 작업표 줄: 그날 작업표 + 다른 날 작업표인데 그날 작업한 B/L(workedBls).
 * 더 뒤에 또 작업한 B/L(laterBls)은 그 뒤 날짜로 옮겨 갔으므로 뺀다. others = 옮겨 온 B/L의 모든 날짜 작업표 줄
 */
export function dayItems(date: string, sheet: RiItem[], workedBls: string[], laterBls: string[], others: RiItem[]): RiItem[] {
  const own = new Set(sheet.map((x) => x.bl))
  const carried = [...new Set(workedBls)].filter((bl) => !own.has(bl)).flatMap((bl) => {
    const rows = others.filter((x) => x.bl === bl)
    const days = rows.map((x) => x.baseDate).sort()
    const from = days.filter((d) => d <= date).at(-1) ?? days[0]
    return rows.filter((x) => x.baseDate === from)
  })
  const later = new Set(laterBls)
  return [...sheet, ...carried].filter((x) => !later.has(x.bl))
}

type Row = { bl: string; opened: number; inspected: number; repacked: number }

export async function fetchRiDay(client: SupabaseClient, date: string): Promise<{ items: RiItem[]; work: RiWork[]; workRows: RiItem[] }> {
  const [sheet, worked] = await Promise.all([
    fetchRi(client, date),
    client.from('ri_work').select('bl, opened, inspected, repacked').eq('day', date),
  ])
  if (worked.error) throw new Error(worked.error.message)
  const work = (worked.data as Row[]).map((r): RiWork => ({ bl: r.bl, counts: [r.opened, r.inspected, r.repacked] }))
  const own = new Set(sheet.map((x) => x.bl))
  const moved = work.map((w) => w.bl).filter((bl) => !own.has(bl))
  const bls = [...own, ...moved]
  if (!bls.length) return { items: [], work, workRows: [] }
  const [later, others] = await Promise.all([
    client.from('ri_work').select('bl').gt('day', date).in('bl', bls),
    moved.length ? fetchRiByBl(client, moved) : [],
  ])
  if (later.error) throw new Error(later.error.message)
  return {
    items: dayItems(date, sheet, moved, (later.data as { bl: string }[]).map((r) => r.bl), others),
    work,
    workRows: dayItems(date, sheet, moved, [], others), // 뒤 날짜로 옮겨 간 B/L도 그날 한 일에는 남는다
  }
}

/** 그날 작업표나 한 작업이 있는지 */
export async function hasRi(client: SupabaseClient, date: string): Promise<boolean> {
  const found = await Promise.all([
    client.from('ri_items').select('bl').eq('base_date', date).limit(1),
    client.from('ri_work').select('bl').eq('day', date).limit(1),
  ])
  for (const { error } of found) if (error) throw new Error(error.message)
  return found.some(({ data }) => data!.length > 0)
}

/** 처음 열 날짜: 오늘 작업한 건이 있으면 오늘, 아니면 가장 최근 작업표 날짜(없으면 오늘) */
export async function firstRiDate(client: SupabaseClient, today: string): Promise<string> {
  const { data, error } = await client.from('ri_work').select('bl').eq('day', today).limit(1)
  if (error) throw new Error(error.message)
  return data.length ? today : (await latestRiDate(client)) ?? today
}
