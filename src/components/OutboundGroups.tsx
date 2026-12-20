import { useState } from 'react'
import type { Outbound } from '../domain/types'
import { formatDay } from '../lib/dates'
import { groupByDispatch, seqLabel, sortBySeq, vehicleChips } from '../lib/outboundGroups'
import { inspectLabel, type ProgressMap } from '../inspection/progress'
import { kg, tons } from './format'
import { Expand } from './motion'

/**
 * 출고를 묶어 접어 둔다. 배차가 붙은 날은 도착일 → 차량(배차 줄)으로, 아니면 도착지별로.
 * 묶음 머리에 입문시간·RI 남은 수(단계별), 펼치면 한 건 2줄(B/L). 날짜가 바뀌면 부모가 key로 새로 만든다(모두 접힘).
 */
export function OutboundGroups({ items, onOpen, progress }: { items: Outbound[]; onOpen: (x: Outbound) => void; progress?: ProgressMap }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n })

  // 펼치지 않아도 보이게: 입문시간과 검사필요 건수는 묶음 머리에
  const times = (list: Outbound[]) => [...new Set(list.flatMap((x) => (x.gateTime ? [x.gateTime] : [])))].join('·')
  const inspect = (list: Outbound[]) => {
    const n = new Map<string, number>()
    for (const x of list) { const l = inspectLabel(x, progress); if (l) n.set(l, (n.get(l) ?? 0) + 1) }
    return [...n].map(([l, c]) => <span key={l} className="badge inspect">{l} {c}</span>)
  }
  const riBadge = (x: Outbound) => { const l = inspectLabel(x, progress); return l && <span className="badge inspect">{l}</span> }

  const group = (k: string, head: React.ReactNode, list: Outbound[], showDest = false) => {
    const isOpen = open.has(k)
    return (
      <section key={k} className="og-group">
        <button className="og-head" aria-expanded={isOpen} onClick={() => toggle(k)}>
          <span className="og-arrow" aria-hidden>{isOpen ? '▼' : '▶'}</span>
          {head}
        </button>
        <Expand open={isOpen}>{list.map((x) => (
          <button key={x.id} className="og-row" onClick={() => onOpen(x)}>
            <span className="og-line1">
              {x.seq !== null && <span className="og-seq">{x.seq}</span>}
              {x.sameDay && <span className="badge urgent">당일착</span>}
              {riBadge(x)}
              <span className="og-item">{x.bl ?? '-'}</span>
            </span>
            <span className="og-line2">{x.qtyText ?? '-'} · {kg(x.weightKg)}{showDest && x.destination ? ` · ${x.destination}` : ''}</span>
            <span className="og-chev" aria-hidden>›</span>
          </button>
        ))}</Expand>
      </section>
    )
  }

  if (items.some((x) => x.dispatch)) {
    return (
      <div className="og">
        {groupByDispatch(items).map((s) => (
          <div key={`${s.arrive}|${s.invar}`}>
            <button className="og-section" aria-expanded={!open.has(`h|${s.arrive}|${s.invar}`)} onClick={() => toggle(`h|${s.arrive}|${s.invar}`)}>
              <span className="og-arrow" aria-hidden>{open.has(`h|${s.arrive}|${s.invar}`) ? '▶' : '▼'}</span>
              {s.arrive ? `${formatDay(s.arrive)} 도착` : '당착'}
              {s.invar && <span className="badge invar">INVAR</span>}
              <span className="og-section-sum">{s.groups.reduce((n, g) => n + g.items.length, 0)}건</span>
            </button>
            <Expand open={!open.has(`h|${s.arrive}|${s.invar}`)}>{s.groups.map((g) => group(`d|${s.arrive}|${s.invar}|${g.key}`, (
              // 출고 담당자는 '몇 번에 무슨 차'를 본다: 순번 먼저, 그 옆에 차량, 아래에 도착지
              <span className="og-disp">
                <span className="og-disp1">
                  <b className="og-seqs">{seqLabel(g.items.flatMap((x) => (x.seq === null ? [] : [x.seq])))}</b>
                  {g.vehicles
                    ? vehicleChips(g.vehicles).map((c, i) => <span key={i} className={`og-veh ${c.tone}`}>{c.icon} {c.label}</span>)
                    : <span className="og-veh none">배차 전 출발</span>}
                </span>
                {/* 비고는 잘리지 않게 줄을 따로, 검사필요는 시간 줄 앞에 */}
                {g.note && <span className="og-note">{g.note}</span>}
                <span className="og-disp2">
                  {inspect(g.items)}
                  {times(g.items) && <b className="og-time">{times(g.items)} · </b>}
                  {[...new Set(g.items.map((x) => x.destination ?? '도착지 없음'))].join(' · ')} · {g.items.length}건 · {tons(g.weightKg)}
                </span>
              </span>
            ), g.items, new Set(g.items.map((x) => x.destination)).size > 1))}</Expand>
          </div>
        ))}
      </div>
    )
  }

  // 배차표가 오기 전: 출고 담당자가 번호를 보며 픽업하므로 접지 않고 출고번호 순으로 한 줄씩
  return (
    <>
    <h2 className="og-section">출고 · 출고번호 순<span className="og-section-sum">{items.length}건</span></h2>
    <div className="og og-flat">
      {sortBySeq(items).map((x) => (
        <button key={x.id} className="og-row og-card" onClick={() => onOpen(x)}>
          <span className="og-line1">
            <b className="og-no">{x.seq ?? '-'}</b>
            {x.sameDay && <span className="badge urgent">당일착</span>}
            {riBadge(x)}
            {x.gateTime && <b className="og-time">{x.gateTime}</b>}
            <span className="og-item">{x.destination ?? '도착지 없음'}</span>
          </span>
          <span className="og-line2">{x.bl ?? '-'} · {x.qtyText ?? '-'} · {kg(x.weightKg)}</span>
          <span className="og-chev" aria-hidden>›</span>
        </button>
      ))}
    </div>
    </>
  )
}
