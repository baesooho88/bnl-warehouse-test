import { useState } from 'react'
import type { Inbound } from '../domain/types'
import { CONTAINER_STATUSES, type ContainerStatus } from '../inbound/containerStatus'
import { containerStates } from '../lib/inboundGroups'
import { truckCount, vehicleChips } from '../lib/outboundGroups'
import { commentsOf, type CommentMap, type Talk } from '../comments/comments'
import { CommentLines } from './Comments'
import { Icon } from './icons'
import { TruckIcon } from './TruckIcon'
import { isUrgent } from '../lib/urgent'
import { kg, tons } from './format'
import { Expand } from './motion'

export const CNTR_CLASS = { 입고예정: 'plan', 입고됨: 'in', 반입됨: 'done' } as const

// 파일의 '구분' 칸은 이미 B/L 합계('20DC X 14')이고 병합 셀이라 컨테이너마다 반복된다 → 중복만 걷어 낸다
export const containerTypes = (cs: Inbound['containers']) =>
  [...new Set(cs.flatMap((c) => (c.type ? [c.type.replace(/\s*[xX×]\s*/, '×')] : [])))].join(' · ')

const MAX_SHOWN = 4 // 컨테이너가 많은 B/L(14개 등)이 화면을 다 차지하지 않게

/** 앞의 4개만, 나머지는 '외 N개'. 하나만 남으면 그냥 다 보이고, 알림으로 연 컨테이너가 뒤에 있으면 다 보인다. */
export function shownContainers(nos: string[], flash: string | null | undefined) {
  if (nos.length <= MAX_SHOWN + 1 || (flash && nos.indexOf(flash) >= MAX_SHOWN)) return { shown: nos, more: 0 }
  return { shown: nos.slice(0, MAX_SHOWN), more: nos.length - MAX_SHOWN }
}

/** 상태별 개수(진행 순서, 0개 제외) — 색만으로는 뜻을 모르니 글자로도 */
export const statusCounts = (sts: ContainerStatus[]) =>
  CONTAINER_STATUSES.map((st) => [st, sts.filter((x) => x === st).length] as const).filter(([, n]) => n > 0)

export const SHORT = { 입고예정: '예정', 입고됨: '입고', 반입됨: '반입' } as const

/** 진행 순서 거꾸로(반입 → 입고 → 예정): 다 된 것부터 읽히게. 막대는 컨테이너가 여러 개일 때만. */
function CntrSummary({ sts }: { sts: ContainerStatus[] }) {
  const counts = statusCounts(sts).reverse()
  return (
    <>
      <div className="cntr-sum">
        {counts.map(([st, n]) => <span key={st} className={`s-${CNTR_CLASS[st]}`}>{SHORT[st]} {n}</span>)}
      </div>
      {sts.length > 1 && (
        <div className="cntr-bar" aria-hidden="true">
          {/* 0개 칸도 남겨 두어야 상태가 바뀔 때 막대가 차오른다 */}
          {[...CONTAINER_STATUSES].reverse().map((st) => {
            const n = sts.filter((x) => x === st).length
            return <span key={st} className={`s-${CNTR_CLASS[st]}${n ? '' : ' zero'}`} style={{ flexGrow: n }} />
          })}
        </div>
      )}
    </>
  )
}

function CntrList({ list, flash }: { list: { no: string; st: ContainerStatus }[]; flash?: string | null }) {
  const { shown, more } = shownContainers(list.map((c) => c.no), flash)
  return (
    <div className="cntr-list">
      {list.slice(0, shown.length).map(({ no, st }, i) => (
        <span key={`${no}${i}`} className={`cntr s-${CNTR_CLASS[st]}${no === flash ? ' flash' : ''}`} title={st} aria-label={`${no} ${st}`}>{no}</span>
      ))}
      {more > 0 && <span className="cntr more">외 {more}개</span>}
    </div>
  )
}

/** 지게차용: 카드 오른쪽 컨테이너 칸 전체가 버튼 하나. 누르면 컨테이너 창이 열린다 */
function CntrOpen({ list, flash, onClick }: { list: { no: string; st: ContainerStatus }[]; flash?: string | null; onClick: () => void }) {
  const arrived = list.filter((c) => c.st !== '입고예정').length
  return (
    <button className="cntr-open" onClick={onClick} aria-label={`컨테이너 ${list.length}대 중 ${arrived}대 입고, 컨테이너 창 열기`}>
      <CntrList list={list} flash={flash} />
      <span className="cntr-open-go">입고 {arrived}/{list.length} ›</span>
    </button>
  )
}

/** 컨테이너가 모두 입고됐을 때만 보인다. 반입은 카드(B/L)째로 한 번에 */
function StoreButton({ list, onStore }: { list: { st: ContainerStatus }[]; onStore: (status: ContainerStatus) => Promise<string> }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  if (!list.length || list.some((c) => c.st === '입고예정')) return null
  const stored = list.every((c) => c.st === '반입됨')
  const press = async () => {
    if (stored && !window.confirm('반입을 되돌릴까요?')) return
    setBusy(true)
    setMessage(await onStore(stored ? '입고됨' : '반입됨'))
    setBusy(false)
  }
  return (
    <div className="store">
      <button className={`btn${stored ? ' stored' : ' primary'}`} disabled={busy} onClick={() => void press()}>{busy ? '저장 중…' : stored ? '✓ 반입됨' : '반입하기'}</button>
      {message && <p className="sheet-msg" role="alert">{message}</p>}
    </div>
  )
}

/** 컨테이너가 있는 카드가 함께 받는 것. onStore가 없으면(권한 없음) 반입 버튼도 없다 */
interface CntrProps { comments: CommentMap; statuses: Map<string, ContainerStatus>; flash?: string | null; onOpenCntrs: () => void; onStore?: (status: ContainerStatus) => Promise<string> }

const VehicleList = ({ vehicles }: { vehicles: string }) => (
  <div className="cntr-list">{vehicleChips(vehicles).map((c, i) => <span key={i} className={`og-veh ${c.tone}`}><TruckIcon tone={c.tone} /> {c.label}</span>)}</div>
)
const lclMeta = (x: Inbound) => [x.hull && `호선 ${x.hull}`, x.qty !== null && `${x.qty}개`, x.weightKg !== null && kg(x.weightKg)].filter(Boolean).join(' · ')

/** LCL: 컨테이너 번호 대신 구분(항공·역보세 등)과 차량. 구분이 'LCL'이면 배지는 'LCL'만. */
function LclCard({ item, onOpen, comments }: { item: Inbound; onOpen: (x: Inbound) => void } & Pick<CntrProps, 'comments'>) {
  const urgent = isUrgent(item.note)
  return (
    <section id={`in-${item.id}`} className={`card in lcl split${urgent ? ' urgent' : ''}`}>
      <div className="card-row">
        <button className="in-group-head card-main" onClick={() => onOpen(item)}>
          <div className="card-main">
            <div className="top">
              {urgent && <span className="badge urgent">★ 긴급</span>}
              <span className="badge lcl">{!item.cargo || item.cargo === 'LCL' ? 'LCL' : `LCL·${item.cargo}`}</span>
              <b className="bl">{item.bl}</b>
            </div>
            <div className="item">{item.item ?? '(품명 없음)'}</div>
            <div className="meta">{lclMeta(item)}</div>
          </div>
          {item.vehicles && <VehicleList vehicles={item.vehicles} />}
        </button>
      </div>
      {item.note && <div className="note-box"><b>비고</b> {item.note}</div>}
      <CommentLines list={commentsOf(comments, [item.bl])} onClick={() => onOpen(item)} />
    </section>
  )
}

export function InboundCard({ item, onOpen, comments, statuses, flash, onOpenCntrs, onStore }: { item: Inbound; onOpen: (x: Inbound) => void } & CntrProps) {
  if (item.port === 'LCL') return <LclCard item={item} onOpen={onOpen} comments={comments} />
  const urgent = isUrgent(item.note)
  // 상태는 칩 색(회색 입고예정 · 파랑 입고됨 · 초록 ✓ 반입됨)과 아래 개수 줄로
  const list = [...containerStates([item], statuses)].map(([no, st]) => ({ no, st }))
  return (
    <section id={`in-${item.id}`} className={`card in split${urgent ? ' urgent' : ''}`}>
      <div className="card-row">
        <button className="card-main card-open" onClick={() => onOpen(item)}>
          <div className="top">
            {urgent && <span className="badge urgent">★ 긴급</span>}
            <span className="badge in">입고·{item.port}</span>
            <b className="bl">{item.bl}</b>
          </div>
          <div className="item">{item.item ?? '(품명 없음)'}</div>
          {/* 무슨 컨테이너가 몇 개 오는지 */}
          <div className="meta">{[item.hull && `호선 ${item.hull}`, containerTypes(item.containers)].filter(Boolean).join(' · ')}</div>
          {list.length > 0 && <CntrSummary sts={list.map((c) => c.st)} />}
        </button>
        {list.length > 0 && <CntrOpen list={list} flash={flash} onClick={onOpenCntrs} />}
      </div>
      {item.note && <div className="note-box"><b>비고</b> {item.note}</div>}
      <CommentLines list={commentsOf(comments, [item.bl])} onClick={() => onOpen(item)} />
      {onStore && <StoreButton list={list} onStore={onStore} />}
    </section>
  )
}

/**
 * 혼재: 같은 컨테이너(LCL은 같은 차)에 실린 B/L 여러 건을 카드 하나로 접는다. 펼치면 B/L마다 한 줄(누르면 상세)과 코멘트 쓰기.
 * 컨테이너 색은 B/L 중 가장 덜 진행된 상태(하나라도 입고예정이면 입고예정).
 */
export function InboundGroupCard({ items, open, onToggle, onOpen, comments, onTalk, statuses, flash, onOpenCntrs, onStore }: {
  items: Inbound[]; open: boolean; onToggle: () => void; onOpen: (x: Inbound, bls: string[]) => void; onTalk: (t: Talk) => void
} & CntrProps) {
  const first = items[0]
  const lcl = first.port === 'LCL'
  const cargos = [...new Set(items.flatMap((x) => (x.cargo && x.cargo !== 'LCL' ? [x.cargo] : [])))]
  const bls = items.map((x) => x.bl)
  const keys = bls.filter(Boolean)
  const title = `${lcl ? `차량 ${truckCount(first.vehicles ?? '')}대에` : '같은 컨테이너'} B/L ${items.length}건`
  const urgent = items.some((x) => isUrgent(x.note))
  const names = [...new Set(items.map((x) => x.item ?? '(품명 없음)'))]
  const hulls = [...new Set(items.flatMap((x) => (x.hull ? [x.hull] : [])))]
  const list = [...containerStates(items, statuses)].map(([no, st]) => ({ no, st }))
  return (
    <section id={`in-${first.id}`} className={`card in in-group${lcl ? ' lcl' : ''}${urgent ? ' urgent' : ''}`}>
      <div className="card-row">
        <button className="in-group-head card-main" aria-expanded={open} onClick={onToggle}>
          <div className="card-main">
            <div className="top">
              <span className="og-arrow" aria-hidden>{open ? '▼' : '▶'}</span>
              {urgent && <span className="badge urgent">★ 긴급</span>}
              {lcl ? <span className="badge lcl">{['LCL', ...cargos].join('·')}</span> : <span className="badge in">입고·{first.port}</span>}
              <b className="bl">{title}</b>
            </div>
            <div className="item">{names[0]}{names.length > 1 && ` 외 ${names.length - 1}종`}</div>
            <div className="meta">{[hulls.length > 0 && `호선 ${hulls.slice(0, 3).join('·')}${hulls.length > 3 ? ` 외 ${hulls.length - 3}` : ''}`, containerTypes(first.containers), tons(items.reduce((s, x) => s + (x.weightKg ?? 0), 0))].filter(Boolean).join(' · ')}</div>
            {list.length > 0 && <CntrSummary sts={list.map((c) => c.st)} />}
          </div>
          {lcl && <VehicleList vehicles={first.vehicles ?? ''} />}
        </button>
        {list.length > 0 && <CntrOpen list={list} flash={flash} onClick={onOpenCntrs} />}
      </div>
      <Expand open={open}>
        {keys.length > 0 && <button className="og-row cmt-write" onClick={() => onTalk({ keys, title })}><Icon name="코멘트" />코멘트 쓰기</button>}
        {items.map((x) => (
          <button key={x.id} className="og-row" onClick={() => onOpen(x, bls)}>
            <span className="og-line1">
              {isUrgent(x.note) && <span className="badge urgent">긴급</span>}
              <b className="og-item">{x.bl || '-'}</b>
            </span>
            <span className="og-line2">{x.item ?? '(품명 없음)'} · {lcl ? lclMeta(x) : kg(x.weightKg)}{lcl && x.note && <span className="og-note">비고 {x.note}</span>}</span>
            <span className="og-chev" aria-hidden>›</span>
          </button>
        ))}
      </Expand>
      <CommentLines list={commentsOf(comments, keys)} onClick={() => onTalk({ keys, title })} />
      {onStore && <StoreButton list={list} onStore={onStore} />}
    </section>
  )
}
