import { useEffect, useMemo, useState } from 'react'
import { DateNav } from '../components/DateNav'
import { SlidePill } from '../components/motion'
import { tons } from '../components/format'
import { InboundCard, InboundGroupCard } from '../components/InboundCard'
import { groupInbound } from '../lib/inboundGroups'
import { useContainerStatuses } from '../inbound/useContainerStatuses'
import { useInspections } from '../inspection/useInspections'
import { OutboundGroups, TodoTiles } from '../components/OutboundGroups'
import type { Inbound, Outbound } from '../domain/types'
import { repo } from '../repo'
import type { DispatchGroup } from '../lib/outboundGroups'
import { TODOS, todosOf, type Todo } from '../lib/todo'
import type { DayData } from '../storage/repository'

type Filter = '전체' | '입고' | '출고'

export function ListScreen(props: {
  date: string
  onDateChange: (d: string) => void
  stepDate?: (d: string, dir: 1 | -1) => Promise<string>
  onOpenIn: (x: Inbound, bls?: string[]) => void
  onOpenOut: (x: Outbound) => void
  onOpenTruck: (g: DispatchGroup) => void
  onGoUpload: () => void
  canUpload: boolean
  dataVersion: number
  focusCntr?: string | null // 알림으로 연 컨테이너
  onFocused?: () => void
}) {
  const { date, dataVersion, focusCntr, onFocused, onOpenIn } = props
  const [data, setData] = useState<DayData | null>(null)
  const [filter, setFilter] = useState<Filter>('전체')
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n })

  useEffect(() => {
    let alive = true
    repo.getRange(date, date).then((d) => alive && setData(d))
    return () => { alive = false }
  }, [date, dataVersion])

  const inbound = data?.inbound ?? []
  // LCL은 북항·신항 카드 아래로
  const groups = useMemo(() => groupInbound(data?.inbound ?? []).sort((a, b) => Number(a[0].port === 'LCL') - Number(b[0].port === 'LCL')), [data])

  // 알림의 컨테이너가 이 날짜에 있으면: 그 카드로 내려가 컨테이너를 반짝인다(묶음이면 펼쳐 B/L까지). 없으면 데이터가 들어올 때 다시 본다.
  const [flash, setFlash] = useState<string | null>(null)
  useEffect(() => {
    if (!focusCntr) return
    const g = groups.find((xs) => xs.some((x) => x.containers.some((c) => c.no === focusCntr)))
    if (!g) return
    onFocused?.()
    setFilter('전체')
    if (g.length > 1) setOpen((s) => new Set(s).add(g[0].id))
    setFlash(focusCntr)
    requestAnimationFrame(() => document.getElementById(`in-${g[0].id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  }, [focusCntr, groups, onFocused])
  // 반짝임을 끝내 두어야 같은 컨테이너 알림이 또 와도 다시 반짝인다
  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), 4000)
    return () => clearTimeout(t)
  }, [flash])
  const { statuses } = useContainerStatuses(inbound.map((x) => x.bl))
  const outbound = data?.outbound ?? []
  const { progress } = useInspections()
  // 상차 전에 확인할 일(검사·재포장·당일착). 고른 칸은 날짜를 넘기거나 그 일이 다 끝나면 풀린다
  const dispatched = outbound.some((x) => x.dispatch)
  const counts = Object.fromEntries(TODOS.map((t) => [t, outbound.filter((x) => todosOf(x, progress, dispatched).includes(t)).length])) as Record<Todo, number>
  const [pick, setPick] = useState<{ date: string; todo: Todo } | null>(null)
  const only = pick?.date === date && counts[pick.todo] ? pick.todo : null
  const inCount = (p: Inbound['port']) => inbound.filter((x) => x.port === p).length
  const empty = data !== null && !inbound.length && !outbound.length

  return (
    <>
      <DateNav date={date} onChange={props.onDateChange} step={props.stepDate} />
      {empty ? (
        <div className="empty">
          <p>이 날짜에는 데이터가 없어요</p>
          {props.canUpload
            ? <button className="btn primary" onClick={props.onGoUpload}>엑셀 올리러 가기</button>
            : <p className="hint">관리자가 올리면 바로 보여요</p>}
        </div>
      ) : (
        <>
          {filter !== '입고' && outbound.length > 0 && <TodoTiles counts={counts} only={only} onPick={(todo) => setPick(todo && { date, todo })} />}
          <div className="filters has-pill" role="group" aria-label="구분">
            <SlidePill />
            {(['전체', '입고', '출고'] as Filter[]).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}{f === '입고' ? ` ${inbound.length}` : f === '출고' ? ` ${outbound.length}` : ''}</button>
            ))}
          </div>
          {/* 넓은 화면(PC)에서는 입고 | 출고 두 칸, 휴대폰에서는 확인할 일이 있는 출고부터 */}
          <div className="io-cols">
            {filter !== '입고' && outbound.length > 0 && (
              <div className="io-col">
                <OutboundGroups key={props.date} items={outbound} only={only} onOpen={props.onOpenOut} onOpenTruck={props.onOpenTruck} progress={progress} />
              </div>
            )}
            {filter !== '출고' && inbound.length > 0 && (
              <div className="io-col io-in">
                <h2 className="og-section io-head">입고<span className="og-section-sum">{inbound.length}건</span></h2>
                <p className="in-sum">북항 {inCount('북항')} · 신항 {inCount('신항')}{inCount('LCL') > 0 && ` · LCL ${inCount('LCL')}`} · 컨테이너 {inbound.reduce((s, x) => s + x.containers.length, 0)}대 · {tons(inbound.reduce((s, x) => s + (x.weightKg ?? 0), 0))}</p>
                {groups.map((g) => (g.length === 1
                  ? <InboundCard key={g[0].id} item={g[0]} onOpen={onOpenIn} statuses={statuses} flash={flash} />
                  : <InboundGroupCard key={g[0].id} items={g} open={open.has(g[0].id)} onToggle={() => toggle(g[0].id)} onOpen={onOpenIn} statuses={statuses} flash={flash} />))}
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}
