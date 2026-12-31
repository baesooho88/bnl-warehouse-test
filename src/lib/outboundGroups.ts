import type { Outbound } from '../domain/types'

/** 배차표 전 화면: 출고번호(순번) 순, 번호 없는 건은 뒤로(원래 순서 유지) */
export const sortBySeq = (items: Outbound[]) => [...items].sort((a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity))

export interface DispatchGroup { key: number; vehicles: string; note: string | null; items: Outbound[]; weightKg: number; cbm: number }
export interface DispatchSection { arrive: string | null; invar: boolean; groups: DispatchGroup[] }

/**
 * 배차가 붙은 날: 도착일 구역(당착 먼저, 같은 날은 INVAR가 뒤) → 배차 줄(차 한 대분) 순서.
 * 배차에 없는 건(line 0, 이미 나간 당착)은 당착 구역 맨 끝.
 */
export function groupByDispatch(items: Outbound[]): DispatchSection[] {
  const sections = new Map<string, DispatchSection>()
  for (const x of items) {
    const d = x.dispatch ?? { line: 0, arrive: null, vehicles: '', note: null, invar: false }
    const sk = `${d.arrive ?? ''}|${d.invar}`
    const sec = sections.get(sk) ?? { arrive: d.arrive, invar: d.invar, groups: [] }
    sections.set(sk, sec)
    let g = sec.groups.find((y) => y.key === d.line)
    if (!g) sec.groups.push((g = { key: d.line, vehicles: d.vehicles, note: d.note, items: [], weightKg: 0, cbm: 0 }))
    g.items.push(x)
    g.weightKg += x.weightKg ?? 0
    g.cbm += x.cbm ?? 0
  }
  const order = (s: DispatchSection) => `${s.arrive ?? '0000'}|${s.invar ? 1 : 0}`
  return [...sections.values()]
    .sort((a, b) => order(a).localeCompare(order(b)))
    .map((s) => ({
      ...s,
      groups: s.groups
        .sort((a, b) => (a.key || Infinity) - (b.key || Infinity))
        .map((g) => ({ ...g, items: g.items.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)) })),
    }))
}

/** [12,13,…,19,30] → '12~19, 30'. 배차표처럼 3개 이상 이어질 때만 범위로 쓴다. 한 순번에 B/L이 여러 건이라 같은 순번이 여러 번 온다. */
export function seqLabel(seqs: number[]): string {
  const s = [...new Set(seqs)].sort((a, b) => a - b)
  const out: string[] = []
  for (let i = 0; i < s.length; ) {
    let j = i
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++
    if (j - i >= 2) out.push(`${s[i]}~${s[j]}`)
    else for (let k = i; k <= j; k++) out.push(String(s[k]))
    i = j + 1
  }
  return out.join(', ')
}

/** 차량 카드의 B/L 줄: 하나면 번호 전체, 여럿이면 끝 4자리. 급한 것 먼저, 6개부터는 4개만 두고 나머지는 수로 */
export function truckBls(items: Outbound[], urgent: (x: Outbound) => boolean) {
  const hot = new Set(items.filter(urgent).map((x) => x.bl))
  const bls = [...new Set(items.flatMap((x) => (x.bl ? [x.bl] : [])))].sort((a, b) => Number(hot.has(b)) - Number(hot.has(a)))
  const shown = bls.length > 5 ? bls.slice(0, 4) : bls
  return { shown: shown.map((bl) => ({ bl, text: bls.length > 1 ? bl.slice(-4) : bl, hot: hot.has(bl) })), more: bls.length - shown.length }
}

/** '11T×1 · 25T×1' → 2대, '4대' → 4대 */
export const truckCount = (vehicles: string) =>
  vehicles.split(' · ').reduce((s, v) => s + Number(v.match(/×(\d+)$|^(\d+)대$/)?.slice(1).find(Boolean) ?? 1), 0)

/** tone: 그림과 색. t1·t5(2.5~5T)·t8·t11·t25(15T 이상)·ttr(트레일러)·tlb(LB)·t0(차종 모름) */
export interface Vehicle { label: string; tone: 't0' | 't1' | 't5' | 't8' | 't11' | 't25' | 'ttr' | 'tlb' }

/** '8T×1 · 5T×1' → 차량마다 그림과 색 */
export function vehicleChips(vehicles: string): Vehicle[] {
  return vehicles.split(' · ').filter(Boolean).map((label) => {
    if (/대$/.test(label) || label.startsWith('-')) return { label, tone: 't0' } // LCL '4대'
    if (label.startsWith('LB')) return { label, tone: 'tlb' }
    const ton = parseFloat(label)
    if (Number.isNaN(ton)) return { label, tone: 'ttr' }
    return { label, tone: ton <= 1 ? 't1' : ton <= 5 ? 't5' : ton <= 8 ? 't8' : ton <= 11 ? 't11' : 't25' }
  })
}
