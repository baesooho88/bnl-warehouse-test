import { useEffect, useRef, useState } from 'react'
import { CONTAINER_STATUSES, setStatus, statusKey, type ContainerStatus } from '../inbound/containerStatus'
import { useContainerStatuses } from '../inbound/useContainerStatuses'
import { supabase } from '../storage/cloud/supabase'
import { kg, num, tons } from '../components/format'
import type { Inbound, Outbound } from '../domain/types'
import { formatMD, todayIso } from '../lib/dates'
import { splitPhones } from '../lib/phone'
import { terminalLink } from '../lib/terminals'
import { vehicleChips, type DispatchGroup } from '../lib/outboundGroups'
import { destsOf, seqsOf, timesOf } from '../components/OutboundGroups'
import { isUrgent, needsInspection } from '../lib/urgent'
import { inspectLabel } from '../inspection/progress'
import { statusClass } from '../components/InboundCard'
import { useInspections } from '../inspection/useInspections'

// bls: 같은 컨테이너에 실린 B/L들(혼재). 상태를 바꾸면 모두 함께 바뀐다.
export type Detail = { kind: 'in'; item: Inbound; bls?: string[] } | { kind: 'out'; item: Outbound } | { kind: 'truck'; group: DispatchGroup }

function WithPhones({ text }: { text: string | null }) {
  if (!text) return <>-</>
  return (
    <>
      {splitPhones(text).map((p, i) => (p.tel ? <a key={i} href={`tel:${p.tel}`}>{p.text}</a> : <span key={i}>{p.text}</span>))}
    </>
  )
}

function Fields({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="fields">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? '-'}</dd>
        </div>
      ))}
    </dl>
  )
}

const d = (iso: string | null) => (iso ? `${iso} (${formatMD(iso)})` : '-')

/** depth: 몇 번째로 겹쳐 연 상세인지(차량 1 → 그 안의 한 건 2). 뒤로가기 한 번에 맨 위 하나만 닫힌다 */
export function DetailScreen({ detail, depth, onClose, onOpenOut, canEdit = false }: { detail: Detail; depth: number; onClose: (depth: number) => void; onOpenOut: (x: Outbound) => void; canEdit?: boolean }) {
  // 휴대폰 뒤로가기 버튼으로도 닫히게 한다
  useEffect(() => {
    // StrictMode(개발 모드)에서 effect가 두 번 돌아도 기록은 한 번만 쌓는다
    if (!(history.state?.detail >= depth)) history.pushState({ detail: depth }, '')
    const onPop = () => { if (!(history.state?.detail >= depth)) onClose(depth) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [depth, onClose])

  // 빠르게 두 번 누르면 history.back()이 두 번 불려 앱 밖으로 나가므로 한 번만 처리한다
  const closing = useRef(false)
  const close = () => {
    if (closing.current) return
    closing.current = true
    history.back()
  }
  // PC에서는 Esc로도 닫는다
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || closing.current || history.state?.detail !== depth) return
      closing.current = true
      history.back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [depth])
  const raw = detail.kind === 'truck' ? {} : detail.item.raw

  return (
    <div className="detail" role="dialog" aria-modal="true" aria-label="상세">
      <header>
        <button onClick={close}>‹ 뒤로</button>
        <strong>{detail.kind === 'in' ? `입고·${detail.item.port}` : detail.kind === 'truck' ? [seqsOf(detail.group.items) && `${seqsOf(detail.group.items)}번`, detail.group.vehicles || '배차 전 출발'].filter(Boolean).join(', ') : '출고'}</strong>
      </header>
      <div className="body">
        {detail.kind === 'in' ? <InboundBody x={detail.item} bls={detail.bls ?? [detail.item.bl]} canEdit={canEdit} /> : detail.kind === 'truck' ? <TruckBody g={detail.group} onOpen={onOpenOut} /> : <OutboundBody x={detail.item} />}
        {Object.keys(raw).length > 0 && (
          <>
            <h2>원문 (변환하지 못한 값)</h2>
            <Fields rows={Object.entries(raw)} />
          </>
        )}
      </div>
    </div>
  )
}

const md = (iso: string | null) => (iso ? formatMD(iso) : '-')

/** 상세 맨 위 남색 칸: 꼭 봐야 할 것(번호·품명·표시)만 크게. 나머지는 아래 목록에. */
function Hero({ no, label, title, tags, cells }: { no?: React.ReactNode; label: React.ReactNode; title: string; tags: React.ReactNode; cells: [string, React.ReactNode, boolean?][] }) {
  return (
    <>
      <section className="hero">
        <div className="hero-top">
          {no !== undefined && <b className="hero-no">{no}</b>}
          <div className="hero-head">
            <span className="hero-label">{label}</span>
            <h1 className="hero-title">{title}</h1>
          </div>
        </div>
        <div className="hero-tags">{tags}</div>
      </section>
      <section className="hero-grid">
        {cells.map(([k, v, wide]) => <div key={k} className={wide ? 'wide' : undefined}><span>{k}</span><b>{v}</b></div>)}
      </section>
    </>
  )
}

function InboundBody({ x, bls, canEdit }: { x: Inbound; bls: string[]; canEdit: boolean }) {
  return (
    <>
      <Hero label={<span className="mono">{x.bl}</span>} title={x.item ?? '(품명 없음)'}
        tags={<>
          {isUrgent(x.note) && <span className="badge urgent">긴급</span>}
          {x.port === 'LCL' ? <span className="badge lcl">{!x.cargo || x.cargo === 'LCL' ? 'LCL' : `LCL·${x.cargo}`}</span> : <span className="badge in">{x.port}</span>}
          {x.vehicles && vehicleChips(x.vehicles).map((c, i) => <span key={i} className="tag">{c.label}</span>)}
        </>}
        cells={[['기준일', <span className="mono">{md(x.baseDate)}</span>], ['입항일', <span className="mono">{md(x.arrivalDate)}</span>], ['부두 및 창고', x.terminal ?? '-', true]]} />
      <Fields rows={[
        ['선명', x.vessel], ['수량', num(x.qty)], ['중량(kg)', num(x.weightKg)], ['용적(CBM)', num(x.cbm)], ['호선', x.hull], ['P.O', x.po],
        ['도착지', x.destination],
        ...(x.port === 'LCL' ? [['구분', x.cargo ?? null], ['차량', x.vehicles ?? null]] as [string, string | null][] : []),
        ['비고', <WithPhones text={x.note} />],
      ]} />
      {x.port !== 'LCL' && <h2>컨테이너 {x.containers.length}대</h2>}
      {bls.length > 1 && <p className="hint">같은 컨테이너에 B/L {bls.length}건이 실려 있어요{canEdit && ' — 상태를 바꾸면 모두 함께 바뀌어요'}</p>}
      {x.containers.length > 0 && (
        <ContainerTable x={x} bls={bls} canEdit={canEdit} />
      )}
    </>
  )
}

function OutboundBody({ x }: { x: Outbound }) {
  const { progress } = useInspections()
  const riDone = x.bl ? progress.get(x.bl)?.doneAt : undefined
  const ri = inspectLabel(x, progress)
  return (
    <>
      <Hero no={x.seq ?? undefined} label={x.seq !== null ? '출고번호' : '출고'} title={x.item ?? '(품명 없음)'}
        tags={<>
          {ri && <span className="badge inspect">{ri}</span>}
          {x.sameDay && <span className="badge urgent">당일착</span>}
          {x.dispatch?.vehicles && vehicleChips(x.dispatch.vehicles).map((c, i) => <span key={i} className="tag">{c.label}</span>)}
          {x.dispatch?.invar && <span className="tag">INVAR</span>}
        </>}
        cells={[
          ['상차', <span className="mono">{md(x.baseDate)}{x.gateTime && ` ${x.gateTime}`}</span>],
          ['도착', <span className="mono">{md(x.arriveDate ?? x.dispatch?.arrive ?? null)}</span>],
          ['도착지', x.destination ?? '-', true],
        ]} />
      <Fields rows={[
        ['B/L', x.bl && <span className="mono">{x.bl}</span>], ['호선', x.hull], ['PO', x.po],
        ['요청수량', x.qtyText], ['중량(kg)', num(x.weightKg)], ['용적(CBM)', num(x.cbm)], ['BOX NO', x.boxNo],
        ['센터', x.center], ['BNL 입하일자', d(x.bnlInDate)],
        ['MEMO', <WithPhones text={x.memo} />], ['입고 검수 일자', needsInspection(x) && riDone ? <span className="badge ok">RI 완료 {formatMD(todayIso(new Date(riDone)))}</span> : needsInspection(x) ? <span className="badge inspect">{ri}</span> : d(x.inspectedDate)], ['신청자', x.requester], ['Location', x.location],
      ]} />
    </>
  )
}

/** 차 한 대분: 상차 전에 확인할 것 먼저, 그다음 도착지마다 실을 건 */
function TruckBody({ g, onOpen }: { g: DispatchGroup; onOpen: (x: Outbound) => void }) {
  const { progress } = useInspections()
  const ri = g.items.flatMap((x) => { const l = inspectLabel(x, progress); return l ? [{ x, l }] : [] })
  const same = g.vehicles ? g.items.filter((x) => x.sameDay).length : 0 // 배차 전에 나간 건은 챙길 것이 없다
  const name = (x: Outbound) => <>{x.seq !== null && <b>{x.seq}번 </b>}<span className="mono">{x.bl ?? '-'}</span></>
  return (
    <>
      {(ri.length > 0 || same > 0) && (
        <section className="truck-alert">
          <h2>상차 전에 확인할 것</h2>
          {ri.map(({ x, l }) => <button key={x.id} onClick={() => onOpen(x)}><span>{name(x)}</span><b>{l}</b></button>)}
          {same > 0 && <p>오늘 도착해야 하는 건 {same}건 <b>당일착</b></p>}
        </section>
      )}
      <section className="truck-stats">
        {[['건수', `${g.items.length}건`], ['중량', tons(g.weightKg)], ['도착', g.items[0].dispatch?.arrive ? formatMD(g.items[0].dispatch.arrive) : '당착']].map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}
      </section>
      {g.note && <div className="note-box truck-memo"><b>비고</b> <WithPhones text={g.note} /></div>}
      {destsOf(g.items).map((dest) => {
        const list = g.items.filter((x) => (x.destination ?? '도착지 없음') === dest)
        return (
          <section key={dest} className="truck-stop">
            <h2><span>{dest}</span><b>{timesOf(list)}</b></h2>
            {list.map((x) => <button key={x.id} onClick={() => onOpen(x)}><span>{name(x)}</span><span className="muted">{kg(x.weightKg)} ›</span></button>)}
          </section>
        )
      })}
    </>
  )
}

/** 컨테이너별 상태. 관리자는 바꿀 수 있고, 반입됨으로 바꾸면 직원들에게 알림을 보낸다(입고됨은 알림 없음). */
function ContainerTable({ x, bls, canEdit }: { x: Inbound; bls: string[]; canEdit: boolean }) {
  const { statuses, reload } = useContainerStatuses([x.bl])
  const [message, setMessage] = useState('')
  const [tip, setTip] = useState('')
  const link = terminalLink(x.terminal)
  // 부두 조회 화면은 번호를 미리 넣어 열 수 없어서, 번호를 복사해 두고 연다
  function lookup(no: string) {
    void navigator.clipboard?.writeText(no).catch(() => {})
    window.open(link!.url, '_blank', 'noopener')
    setTip(`${no} 번호를 복사했어요. ${link!.name} 화면의 컨테이너 번호 칸에 붙여 넣어 조회하세요`)
  }
  async function change(no: string, status: ContainerStatus) {
    setMessage('')
    try {
      await setStatus(supabase, bls, no, status)
      reload()
      if (status === '반입됨') {
        const { error } = await supabase.functions.invoke('notify', { body: { kind: 'container', date: x.baseDate, containers: [no], status } })
        if (error) setMessage('상태는 바꿨지만 알림을 보내지 못했어요')
      }
    } catch {
      setMessage('저장하지 못했어요. 인터넷을 확인해 주세요')
    }
  }
  return (
    <>
      <table className="containers">
        <thead><tr><th>#</th><th>번호</th><th>구분</th><th>상태</th></tr></thead>
        <tbody>
          {x.containers.map((c, i) => {
            const st = statuses.get(statusKey(x.bl, c.no)) ?? '입고예정'
            return (
              <tr key={i}>
                <td>{i + 1}</td><td>{link ? <button className="link cntr-link" onClick={() => lookup(c.no)} aria-label={`${c.no} ${link.name}에서 조회`}>{c.no} ↗</button> : c.no}</td><td>{c.type ?? '-'}</td>
                <td>{canEdit
                  ? <select className={statusClass(st)} aria-label={`${c.no} 상태`} value={st} onChange={(e) => void change(c.no, e.target.value as ContainerStatus)}>{CONTAINER_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                  : <span className={statusClass(st)}>{st}</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {link && <p className="hint" role="status">{tip || `컨테이너 번호를 누르면 ${link.name} 조회 화면이 열려요`}</p>}
      {message && <p className="sheet-msg" role="alert">{message}</p>}
    </>
  )
}
