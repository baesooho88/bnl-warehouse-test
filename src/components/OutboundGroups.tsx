import { Fragment } from 'react'
import type { Outbound } from '../domain/types'
import { commentsOf, outKeys, type CommentMap } from '../comments/comments'
import { formatDay } from '../lib/dates'
import { groupByDispatch, seqLabel, sortBySeq, truckBls, vehicleChips, type DispatchGroup } from '../lib/outboundGroups'
import { TODOS, todosOf, type Todo } from '../lib/todo'
import { inspectNote } from '../lib/urgent'
import { CommentLines } from './Comments'
import { dec1, kg } from './format'
import { Icon } from './icons'
import { InspectBadge } from './InspectBadge'
import { Odometer } from './motion'
import { TruckIcon } from './TruckIcon'

export const seqsOf = (items: Outbound[]) => seqLabel(items.flatMap((x) => (x.seq === null ? [] : [x.seq])))
export const timesOf = (items: Outbound[]) => [...new Set(items.flatMap((x) => (x.gateTime ? [x.gateTime] : [])))].join('·')
const itemsOf = (items: Outbound[]) => [...new Set(items.map((x) => x.item ?? '(품명 없음)'))]
export const destsOf = (items: Outbound[]) => [...new Set(items.map((x) => x.destination ?? '도착지 없음'))]

/** 맨 위 두 칸: 상차 전에 확인할 일의 건수. 누르면 그 일이 있는 것만 본다(다시 누르면 전체) */
export function TodoTiles({ counts, only, onPick }: { counts: Record<Todo, number>; only: Todo | null; onPick: (t: Todo | null) => void }) {
  const icon = { 검사필요: 'RI', 당일착: '시계' } as const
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
 * 출고 목록. 배차가 붙은 날은 차량(배차 줄)마다 카드 하나, 배차표 순서 그대로. 누르면 그 차의 상세.
 * 배차표가 오기 전에는 담당자가 번호를 보며 픽업하므로 출고번호 순 그대로.
 */
export function OutboundGroups({ items, only, onOpen, onOpenTruck, comments }: {
  items: Outbound[]; only: Todo | null; onOpen: (x: Outbound) => void; onOpenTruck: (g: DispatchGroup) => void; comments: CommentMap
}) {
  const dispatched = items.some((x) => x.dispatch)
  const said = (list: Outbound[]) => <CommentLines list={commentsOf(comments, outKeys(list))} />
  const todos = (x: Outbound) => todosOf(x, dispatched)

  if (dispatched) {
    const badges = (list: Outbound[]) => {
      const n = new Map<string, number>()
      for (const x of list) { const t = inspectNote(x); if (t) n.set(t, (n.get(t) ?? 0) + 1) }
      const same = list.filter((x) => todos(x).includes('당일착')).length
      return (n.size > 0 || same > 0) && (
        <span className="truck-badges">
          {same > 0 && <span className="badge urgent">당일착 {same}</span>}
          {/* 자리가 모자라면 뒤가 잘리므로 '대기'부터 */}
          {[...n].sort(([a], [b]) => Number(b.includes('대기')) - Number(a.includes('대기'))).map(([t, c]) => <InspectBadge key={t} text={t} count={c} />)}
        </span>
      )
    }
    // 카드 크기를 모두 같게: 줄마다 한 줄씩만(전부는 누르면 상세에). 코멘트가 있는 카드만 그만큼 길어진다. 비고·표시 줄은 그날 하나라도 있으면 모든 카드에 자리를 둔다
    const all = groupByDispatch(items)
    const extra = all.some((s) => s.groups.some((g) => g.note || badges(g.items)))
    const line = (names: string[], unit: string) => <><span className="cut">{names[0]}</span>{names.length > 1 && <span>외 {names.length - 1}{unit}</span>}</>
    const card = (g: DispatchGroup) => {
      const chips = vehicleChips(g.vehicles)
      const bls = truckBls(g.items, (x) => todos(x).includes('당일착'))
      return (
        <button key={g.key} className="truck" onClick={() => onOpenTruck(g)}>
          <span className="truck-tiles">
            {chips.map((c, i) => <span key={i} className={`truck-tile og-veh ${c.tone}`}><TruckIcon tone={c.tone} /><b>{c.label.replace(/×1$/, '')}</b></span>)}
            {!chips.length && <span className="truck-tile og-veh t0 gone" aria-hidden>✓</span>}
          </span>
          <span className="truck-main">
            <span className="truck-top">
              <b className="og-seqs">{seqsOf(g.items)}</b>
              <span className="truck-veh">{[!chips.length && '배차 전 출발', timesOf(g.items)].filter(Boolean).join(', ')}</span>
            </span>
            <span className="truck-line">{line(itemsOf(g.items), '종')}</span>
            <span className="truck-line truck-dest">{line(destsOf(g.items), '곳')}</span>
            {extra && <span className="truck-line truck-extra">{badges(g.items)}{g.note && <span className="cut">{g.note}</span>}</span>}
          </span>
          <span className="truck-line truck-bls">
            <span className="muted">B/L</span>
            <span className="cut">{bls.shown.map((b, i) => <Fragment key={b.bl}>{i > 0 && ' · '}<span className={b.hot ? 'bl hot' : 'bl'}>{b.text}</span></Fragment>)}{!bls.shown.length && '-'}</span>
            {bls.more > 0 && <span>외 {bls.more}건</span>}
          </span>
          <span className="truck-nums">
            {[[g.items.length, '건'], [dec1(g.weightKg / 1000), 'T'], [dec1(g.cbm), 'CBM']].map(([n, unit]) => <span key={unit}><b>{n}</b> {unit}</span>)}
          </span>
          {said(g.items)}
        </button>
      )
    }
    // 확인할 일을 골랐으면 그 일이 있는 차만(차 안의 다른 건도 함께 보인다)
    const sections = all
      .map((s) => ({ ...s, groups: only ? s.groups.filter((g) => g.items.some((x) => todos(x).includes(only))) : s.groups }))
      .filter((s) => s.groups.length)
    return (
      <div className="og">
        {sections.map((s) => (
          <section key={`${s.arrive}|${s.invar}`}>
            <h2 className="og-section">
              {s.arrive ? `${formatDay(s.arrive)} 도착` : '당착'}
              {s.invar && <span className="badge invar">INVAR</span>}
              <span className="og-section-sum">{s.groups.reduce((n, g) => n + g.items.length, 0)}건</span>
            </h2>
            <div className="truck-list">{s.groups.map(card)}</div>
          </section>
        ))}
      </div>
    )
  }

  const list = sortBySeq(only ? items.filter((x) => todos(x).includes(only)) : items)
  return (
    <>
    <h2 className="og-section">출고 · 출고번호 순{only && ` · ${only}만`}<span className="og-section-sum">{list.length}건</span></h2>
    <div className="og og-flat">
      {list.map((x) => {
        return (
          <button key={x.id} className="og-row og-card" onClick={() => onOpen(x)}>
            <span className="og-line1">
              <b className="og-no">{x.seq ?? '-'}</b>
              {x.sameDay && <span className="badge urgent">당일착</span>}
              <InspectBadge text={inspectNote(x)} />
              {x.gateTime && <b className="og-time">{x.gateTime}</b>}
              <span className="og-item">{x.destination ?? '도착지 없음'}</span>
            </span>
            <span className="og-line2">{x.bl ?? '-'} · {x.qtyText ?? '-'} · {kg(x.weightKg)}</span>
            <span className="og-chev" aria-hidden>›</span>
            {said([x])}
          </button>
        )
      })}
    </div>
    </>
  )
}
