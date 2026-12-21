import type { Inbound } from '../domain/types'
import { CONTAINER_STATUSES, statusKey, type ContainerStatus } from '../inbound/containerStatus'
import { vehicleChips } from '../lib/outboundGroups'
import { isUrgent } from '../lib/urgent'
import { kg, tons } from './format'
import { Expand } from './motion'

const CNTR_CLASS = { 입고예정: 'plan', 입고됨: 'in', 반입됨: 'done' } as const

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

const SHORT = { 입고예정: '예정', 입고됨: '입고', 반입됨: '✓ 반입' } as const

/** 컨테이너 상태 표시: 현장에서 바로 읽히게 글자와 색으로(회색 테두리 예정 · 파랑 입고 · 초록 반입) */
export const statusClass = (st: ContainerStatus) => `cntr-st s-${CNTR_CLASS[st]}`
const StatusBadge = ({ st, n }: { st: ContainerStatus; n?: number }) => <span className={statusClass(st)}>{SHORT[st]}{n !== undefined && ` ${n}`}</span>

/** 상태별 개수와 막대. 진행 순서 거꾸로(반입 → 입고 → 예정): 다 된 것부터 읽히게. 하나뿐이면 번호 옆 표시로 충분하다. */
function CntrSummary({ sts }: { sts: ContainerStatus[] }) {
  if (sts.length < 2) return null
  return (
    <>
      <div className="cntr-sum">{statusCounts(sts).reverse().map(([st, n]) => <StatusBadge key={st} st={st} n={n} />)}</div>
      <div className="cntr-bar" aria-hidden="true">
        {/* 0개 칸도 남겨 두어야 상태가 바뀔 때 막대가 차오른다 */}
        {[...CONTAINER_STATUSES].reverse().map((st) => {
          const n = sts.filter((x) => x === st).length
          return <span key={st} className={`s-${CNTR_CLASS[st]}${n ? '' : ' zero'}`} style={{ flexGrow: n }} />
        })}
      </div>
    </>
  )
}

function CntrList({ list, flash }: { list: { no: string; st: ContainerStatus }[]; flash?: string | null }) {
  const { shown, more } = shownContainers(list.map((c) => c.no), flash)
  return (
    <div className="cntr-list">
      {list.slice(0, shown.length).map(({ no, st }, i) => (
        <span key={`${no}${i}`} className={`cntr${no === flash ? ' flash' : ''}`}><StatusBadge st={st} />{no}</span>
      ))}
      {more > 0 && <span className="cntr more">외 {more}개</span>}
    </div>
  )
}

/** LCL: 컨테이너 번호 대신 구분(항공·역보세 등)과 차량. 구분이 'LCL'이면 배지는 'LCL'만. */
function LclCard({ item, onOpen }: { item: Inbound; onOpen: (x: Inbound) => void }) {
  const urgent = isUrgent(item.note)
  return (
    <button id={`in-${item.id}`} className={`card in lcl${urgent ? ' urgent' : ''}`} onClick={() => onOpen(item)}>
      <div className="card-row">
        <div className="card-main">
          <div className="top">
            {urgent && <span className="badge urgent">★ 긴급</span>}
            <span className="badge lcl">{!item.cargo || item.cargo === 'LCL' ? 'LCL' : `LCL·${item.cargo}`}</span>
            <b className="bl">{item.bl}</b>
          </div>
          <div className="item">{item.item ?? '(품명 없음)'}</div>
          <div className="meta">{[item.hull && `호선 ${item.hull}`, item.qty !== null && `${item.qty}개`, item.weightKg !== null && kg(item.weightKg)].filter(Boolean).join(' · ')}</div>
        </div>
        {item.vehicles && (
          <div className="cntr-list">{vehicleChips(item.vehicles).map((c, i) => <span key={i} className={`og-veh ${c.tone}`}>{c.icon} {c.label}</span>)}</div>
        )}
      </div>
      {item.note && <div className="note-box"><b>비고</b> {item.note}</div>}
    </button>
  )
}

export function InboundCard({ item, onOpen, statuses, flash }: { item: Inbound; onOpen: (x: Inbound) => void; statuses?: Map<string, ContainerStatus>; flash?: string | null }) {
  if (item.port === 'LCL') return <LclCard item={item} onOpen={onOpen} />
  const urgent = isUrgent(item.note)
  const list = item.containers.map((c) => ({ no: c.no, st: statuses?.get(statusKey(item.bl, c.no)) ?? ('입고예정' as const) }))
  return (
    <button id={`in-${item.id}`} className={`card in${urgent ? ' urgent' : ''}`} onClick={() => onOpen(item)}>
      <div className="card-row">
        <div className="card-main">
          <div className="top">
            {urgent && <span className="badge urgent">★ 긴급</span>}
            <span className="badge in">입고·{item.port}</span>
            <b className="bl">{item.bl}</b>
          </div>
          <div className="item">{item.item ?? '(품명 없음)'}</div>
          {/* 무슨 컨테이너가 몇 개 오는지 */}
          <div className="meta">{[item.hull && `호선 ${item.hull}`, containerTypes(item.containers)].filter(Boolean).join(' · ')}</div>
          {list.length > 0 && <CntrSummary sts={list.map((c) => c.st)} />}
        </div>
        {list.length > 0 && <CntrList list={list} flash={flash} />}
      </div>
      {item.note && <div className="note-box"><b>비고</b> {item.note}</div>}
    </button>
  )
}

/**
 * 혼재: 같은 컨테이너에 실린 B/L 여러 건을 카드 하나로 접는다. 펼치면 B/L마다 한 줄(누르면 상세).
 * 컨테이너 상태는 B/L 중 가장 덜 진행된 상태(하나라도 입고예정이면 입고예정).
 */
export function InboundGroupCard({ items, open, onToggle, onOpen, statuses, flash }: {
  items: Inbound[]; open: boolean; onToggle: () => void; onOpen: (x: Inbound, bls: string[]) => void; statuses?: Map<string, ContainerStatus>; flash?: string | null
}) {
  const first = items[0]
  const bls = items.map((x) => x.bl)
  const urgent = items.some((x) => isUrgent(x.note))
  const names = [...new Set(items.map((x) => x.item ?? '(품명 없음)'))]
  const hulls = [...new Set(items.flatMap((x) => (x.hull ? [x.hull] : [])))]
  const order = ['입고예정', '입고됨', '반입됨'] as const
  const status = (no: string) => order[Math.min(...bls.map((bl) => order.indexOf(statuses?.get(statusKey(bl, no)) ?? '입고예정')))]
  const list = [...new Set(first.containers.map((c) => c.no))].map((no) => ({ no, st: status(no) }))
  return (
    <section id={`in-${first.id}`} className={`card in in-group${urgent ? ' urgent' : ''}`}>
      <button className="in-group-head" aria-expanded={open} onClick={onToggle}>
        <div className="card-row">
          <div className="card-main">
            <div className="top">
              <span className="og-arrow" aria-hidden>{open ? '▼' : '▶'}</span>
              {urgent && <span className="badge urgent">★ 긴급</span>}
              <span className="badge in">입고·{first.port}</span>
              <b className="bl">같은 컨테이너 B/L {items.length}건</b>
            </div>
            <div className="item">{names[0]}{names.length > 1 && ` 외 ${names.length - 1}종`}</div>
            <div className="meta">{[hulls.length && `호선 ${hulls.join('·')}`, containerTypes(first.containers), tons(items.reduce((s, x) => s + (x.weightKg ?? 0), 0))].filter(Boolean).join(' · ')}</div>
            <CntrSummary sts={list.map((c) => c.st)} />
          </div>
          <CntrList list={list} flash={flash} />
        </div>
      </button>
      <Expand open={open}>{items.map((x) => (
        <button key={x.id} className="og-row" onClick={() => onOpen(x, bls)}>
          <span className="og-line1">
            {isUrgent(x.note) && <span className="badge urgent">긴급</span>}
            <b className="og-item">{x.bl || '-'}</b>
          </span>
          <span className="og-line2">{x.item ?? '(품명 없음)'} · {kg(x.weightKg)}</span>
          <span className="og-chev" aria-hidden>›</span>
        </button>
      ))}</Expand>
    </section>
  )
}
