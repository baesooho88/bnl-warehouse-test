import type { Outbound } from '../domain/types'
import { formatDay } from '../lib/dates'
import { groupByDispatch, seqLabel, sortBySeq, vehicleChips, type DispatchGroup, type DispatchSection } from '../lib/outboundGroups'
import { TODOS, todosOf, truckCount, type Todo } from '../lib/todo'
import { inspectLabel, type ProgressMap } from '../inspection/progress'
import { kg, tons } from './format'
import { Icon } from './icons'
import { Odometer } from './motion'

export const seqsOf = (items: Outbound[]) => seqLabel(items.flatMap((x) => (x.seq === null ? [] : [x.seq])))
export const timesOf = (items: Outbound[]) => [...new Set(items.flatMap((x) => (x.gateTime ? [x.gateTime] : [])))].join('·')
export const destsOf = (items: Outbound[]) => [...new Set(items.map((x) => x.destination ?? '도착지 없음'))]

/** 맨 위 세 칸: 상차 전에 확인할 일의 건수. 누르면 그 일이 있는 것만 본다(다시 누르면 전체) */
export function TodoTiles({ counts, only, onPick }: { counts: Record<Todo, number>; only: Todo | null; onPick: (t: Todo | null) => void }) {
  const icon = { 검사필요: 'RI', '재포장 대기': '재포장', 당일착: '시계' } as const
  return (
    <section className="todo" aria-label="출고 전에 확인할 일">
      <h2>출고 전에 확인할 일</h2>
      <div className="todo-grid">
        {TODOS.map((t) => (
          <button key={t} className={`todo-tile${t === '검사필요' ? ' hot' : ''}`} aria-pressed={only === t} disabled={!counts[t]} onClick={() => onPick(only === t ? null : t)}>
            <Icon name={icon[t]} />
            <b><Odometer value={counts[t]} /></b>
            <span>{t}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/**
 * 출고 목록. 배차가 붙은 날은 차량(배차 줄)마다 카드 하나, 확인할 일이 있는 차가 먼저. 누르면 그 차의 상세.
 * 배차표가 오기 전에는 담당자가 번호를 보며 픽업하므로 출고번호 순 그대로.
 */
export function OutboundGroups({ items, only, onOpen, onOpenTruck, progress }: {
  items: Outbound[]; only: Todo | null; onOpen: (x: Outbound) => void; onOpenTruck: (g: DispatchGroup) => void; progress?: ProgressMap
}) {
  const dispatched = items.some((x) => x.dispatch)
  const todos = (x: Outbound) => todosOf(x, progress, dispatched)

  if (dispatched) {
    const badges = (list: Outbound[]) => {
      const n = new Map<string, number>()
      for (const x of list) { const l = inspectLabel(x, progress); if (l) n.set(l, (n.get(l) ?? 0) + 1) }
      const same = list.filter((x) => todos(x).includes('당일착')).length
      return (n.size > 0 || same > 0) && (
        <span className="truck-badges">
          {[...n].map(([l, c]) => <span key={l} className="badge inspect">{l} {c}</span>)}
          {same > 0 && <span className="badge urgent">당일착 {same}</span>}
        </span>
      )
    }
    const card = (g: DispatchGroup) => {
      const chips = vehicleChips(g.vehicles)
      return (
        <button key={g.key} className="truck" onClick={() => onOpenTruck(g)}>
          <span className={`truck-disc og-veh ${chips[0]?.tone ?? 't1'}`} aria-hidden>{chips[0]?.icon ?? '✓'}</span>
          <span className="truck-main">
            <span className="truck-top">
              <b className="og-seqs">{seqsOf(g.items)}</b>
              <span className="truck-veh">{[g.vehicles || '배차 전 출발', timesOf(g.items)].filter(Boolean).join(', ')}</span>
            </span>
            {g.note && <span className="truck-note">{g.note}</span>}
            <span className="truck-dest">{destsOf(g.items).join(', ')} · <span>{g.items.length}건 · {tons(g.weightKg)}</span></span>
            {badges(g.items)}
          </span>
        </button>
      )
    }
    const sections = groupByDispatch(items)
    const need = (g: DispatchGroup) => g.items.some((x) => (only ? todos(x).includes(only) : todos(x).length > 0))
    const part = (title: string, want: boolean) => {
      const list: DispatchSection[] = sections.map((s) => ({ ...s, groups: s.groups.filter((g) => need(g) === want) })).filter((s) => s.groups.length)
      if (!list.length) return null
      return (
        <section className="truck-part">
          <h2>{title} <b>{list.reduce((n, s) => n + s.groups.reduce((m, g) => m + truckCount(g.vehicles), 0), 0)}대</b></h2>
          {list.map((s) => (
            <div key={`${s.arrive}|${s.invar}`}>
              <h3 className="og-section">
                {s.arrive ? `${formatDay(s.arrive)} 도착` : '당착'}
                {s.invar && <span className="badge invar">INVAR</span>}
                <span className="og-section-sum">{s.groups.reduce((n, g) => n + g.items.length, 0)}건</span>
              </h3>
              {s.groups.map(card)}
            </div>
          ))}
        </section>
      )
    }
    return <div className="og">{part(only ? `${only} 차` : '확인이 필요한 차', true)}{!only && part('확인할 것 없는 차', false)}</div>
  }

  const list = sortBySeq(only ? items.filter((x) => todos(x).includes(only)) : items)
  return (
    <>
    <h2 className="og-section">출고 · 출고번호 순{only && ` · ${only}만`}<span className="og-section-sum">{list.length}건</span></h2>
    <div className="og og-flat">
      {list.map((x) => {
        const ri = inspectLabel(x, progress)
        return (
          <button key={x.id} className="og-row og-card" onClick={() => onOpen(x)}>
            <span className="og-line1">
              <b className="og-no">{x.seq ?? '-'}</b>
              {x.sameDay && <span className="badge urgent">당일착</span>}
              {ri && <span className="badge inspect">{ri}</span>}
              {x.gateTime && <b className="og-time">{x.gateTime}</b>}
              <span className="og-item">{x.destination ?? '도착지 없음'}</span>
            </span>
            <span className="og-line2">{x.bl ?? '-'} · {x.qtyText ?? '-'} · {kg(x.weightKg)}</span>
            <span className="og-chev" aria-hidden>›</span>
          </button>
        )
      })}
    </div>
    </>
  )
}
