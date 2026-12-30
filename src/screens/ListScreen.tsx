import { useCallback, useEffect, useMemo, useState } from 'react'
import { outKeys, type Talk } from '../comments/comments'
import { useComments } from '../comments/useComments'
import { CommentSheet } from '../components/Comments'
import { DateNav } from '../components/DateNav'
import { Odometer, SlidePill } from '../components/motion'
import { tons } from '../components/format'
import { ContainerSheet } from '../components/ContainerSheet'
import { CNTR_CLASS, InboundCard, InboundGroupCard, SHORT } from '../components/InboundCard'
import { containerStates, groupInbound } from '../lib/inboundGroups'
import { CONTAINER_STATUSES, type ContainerStatus } from '../inbound/containerStatus'
import { useContainerStatuses } from '../inbound/useContainerStatuses'
import { useInspections } from '../inspection/useInspections'
import { OutboundGroups, TodoTiles } from '../components/OutboundGroups'
import type { Inbound, Outbound } from '../domain/types'
import { repo } from '../repo'
import { PUSH_HOLD } from '../push/push'
import { supabase } from '../storage/cloud/supabase'
import type { DispatchGroup } from '../lib/outboundGroups'
import { TODOS, todosOf, type Todo } from '../lib/todo'
import type { DayData } from '../storage/repository'

type Filter = '입고' | '출고'
type InKind = '컨테이너' | 'LCL'
const kindOf = (x: Inbound): InKind => (x.port === 'LCL' ? 'LCL' : '컨테이너')
const FILTER_KEY = 'io-filter' // 마지막에 본 쪽을 이 기기에 기억한다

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
  canEdit: boolean // 컨테이너 입고·반입을 누를 수 있는가
}) {
  const { date, dataVersion, focusCntr, onFocused, onOpenIn } = props
  const [data, setData] = useState<DayData | null>(null)
  const [filter, setFilter] = useState<Filter>(() => (localStorage.getItem(FILTER_KEY) === '입고' ? '입고' : '출고'))
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n })

  useEffect(() => {
    let alive = true
    repo.getRange(date, date).then((d) => alive && setData(d))
    return () => { alive = false }
  }, [date, dataVersion])

  const inbound = data?.inbound ?? []
  const groups = useMemo(() => groupInbound(data?.inbound ?? []), [data])
  // 입고는 컨테이너와 LCL을 나눠 본다. 고른 쪽이 없는 날은 있는 쪽을
  const [wantKind, setWantKind] = useState<InKind>('컨테이너')
  const kindCount = (k: InKind) => inbound.filter((x) => kindOf(x) === k).length
  const kind: InKind = kindCount(wantKind) ? wantKind : wantKind === 'LCL' ? '컨테이너' : 'LCL'
  const shown = inbound.filter((x) => kindOf(x) === kind)

  // 알림의 컨테이너가 이 날짜에 있으면: 그 카드로 내려가 컨테이너를 반짝인다(묶음이면 펼쳐 B/L까지). 없으면 데이터가 들어올 때 다시 본다.
  const [inPick, setInPick] = useState<{ date: string; st: ContainerStatus } | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  useEffect(() => {
    if (!focusCntr) return
    const g = groups.find((xs) => xs.some((x) => x.containers.some((c) => c.no === focusCntr)))
    if (!g) return
    onFocused?.()
    setFilter('입고')
    setWantKind(kindOf(g[0]))
    if (g.length > 1) setOpen((s) => new Set(s).add(g[0].id))
    setInPick(null) // 골라 보던 상태에 가려지지 않게
    setFlash(focusCntr)
  }, [focusCntr, groups, onFocused])
  // 반짝임을 끝내 두어야 같은 컨테이너 알림이 또 와도 다시 반짝인다
  useEffect(() => {
    if (!flash) return
    // '출고'를 보다가 알림을 눌렀으면 입고 카드가 이제 막 그려졌다: 그린 뒤에 내려간다
    document.querySelector('.cntr.flash')?.closest('.card')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const t = setTimeout(() => setFlash(null), 4000)
    return () => clearTimeout(t)
  }, [flash])
  const { statuses, ready, change } = useContainerStatuses(inbound.map((x) => x.bl))
  const canEdit = props.canEdit && ready
  /** 저장하고, 화면에 보일 문제를 돌려준다(없으면 ''). 반입됨이면 직원들에게 알린다(입고됨은 알림 없음). */
  const save = async (g: Inbound[], nos: string[], status: ContainerStatus) => {
    try {
      await change(g.map((x) => x.bl), nos, status)
    } catch {
      return '저장하지 못했어요. 인터넷을 확인해 주세요'
    }
    if (status !== '반입됨' || PUSH_HOLD) return ''
    const { error } = await supabase.functions.invoke('notify', { body: { kind: 'container', date, containers: nos, status } })
    return error ? '반입은 저장했지만 알림을 보내지 못했어요' : ''
  }
  const [cntrsOf, setCntrsOf] = useState<string | null>(null) // 컨테이너 창을 연 카드
  const closeCntrs = useCallback(() => setCntrsOf(null), [])
  const sheet = groups.find((g) => g[0].id === cntrsOf)
  const { comments, reload: reloadComments } = useComments([...inbound.map((x) => x.bl), ...outKeys(data?.outbound ?? [])])
  const [talk, setTalk] = useState<Talk | null>(null) // 코멘트 창을 연 카드
  // 실시간이 끊겨 있어도 방금 쓴 것은 카드에 보이게 닫을 때 다시 읽는다
  const closeTalk = useCallback(() => { setTalk(null); void reloadComments() }, [reloadComments])
  const cntrProps = (g: Inbound[]) => ({
    comments, onTalk: setTalk, statuses, flash, onOpenCntrs: () => setCntrsOf(g[0].id),
    onStore: canEdit ? (st: ContainerStatus) => save(g, [...containerStates(g, statuses).keys()], st) : undefined,
  })
  // 입고 맨 위 칸: 컨테이너 상태별 대수. 누르면 그 상태의 컨테이너가 있는 카드만(다시 누르면 전체)
  const states = containerStates(shown, statuses)
  const inCounts = CONTAINER_STATUSES.map((st) => [st, [...states.values()].filter((x) => x === st).length] as const)
  const onlyIn = inPick?.date === date && inCounts.some(([st, n]) => st === inPick.st && n) ? inPick.st : null
  const outbound = data?.outbound ?? []
  const { progress } = useInspections()
  // 상차 전에 확인할 일(검사·당일착). 고른 칸은 날짜를 넘기거나 그 일이 다 끝나면 풀린다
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
          <div className="filters io-tabs has-pill" role="group" aria-label="구분">
            <SlidePill />
            {(['입고', '출고'] as Filter[]).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => { setFilter(f); localStorage.setItem(FILTER_KEY, f) }}>{f} {f === '입고' ? inbound.length : outbound.length}</button>
            ))}
          </div>
          {data !== null && !(filter === '입고' ? inbound : outbound).length && <p className="empty">이 날짜에는 {filter}가 없어요</p>}
          {filter === '입고' && inbound.length > 0 && (
            <>
              {shown.length < inbound.length && (
                <div className="filters" role="group" aria-label="입고 종류">
                  {(['컨테이너', 'LCL'] as InKind[]).map((k) => (
                    <button key={k} aria-pressed={kind === k} onClick={() => setWantKind(k)}>{k} {kindCount(k)}건</button>
                  ))}
                </div>
              )}
              {states.size > 0 && (
                <section className="todo" aria-label="컨테이너 입고 상태">
                  <h2>컨테이너 입고 상태</h2>
                  <div className="todo-grid tiles-3">
                    {inCounts.map(([st, n]) => (
                      <button key={st} className="todo-tile" aria-pressed={onlyIn === st} disabled={!n} onClick={() => setInPick(onlyIn === st ? null : { date, st })}>
                        <span className="cntr-sum"><span className={`s-${CNTR_CLASS[st]}`}>{SHORT[st]}</span></span>
                        <b><Odometer value={n} /> <small>대</small></b>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <p className="in-sum">{kind === 'LCL' ? `LCL ${shown.length}` : `북항 ${inCount('북항')} · 신항 ${inCount('신항')} · 컨테이너 ${states.size}대`} · {tons(shown.reduce((s, x) => s + (x.weightKg ?? 0), 0))}</p>
              <div className="in-list">
                {groups.filter((g) => kindOf(g[0]) === kind && (!onlyIn || g[0].containers.some((c) => states.get(c.no) === onlyIn))).map((g) => (g.length === 1
                  ? <InboundCard key={g[0].id} item={g[0]} onOpen={onOpenIn} {...cntrProps(g)} />
                  : <InboundGroupCard key={g[0].id} items={g} open={open.has(g[0].id)} onToggle={() => toggle(g[0].id)} onOpen={onOpenIn} {...cntrProps(g)} />))}
              </div>
            </>
          )}
          {filter === '출고' && outbound.length > 0 && (
            <>
              <TodoTiles counts={counts} only={only} onPick={(todo) => setPick(todo && { date, todo })} />
              <OutboundGroups key={props.date} items={outbound} only={only} onOpen={props.onOpenOut} onOpenTruck={props.onOpenTruck} progress={progress} comments={comments} onTalk={setTalk} />
            </>
          )}
        </>
      )}
      {talk && <CommentSheet talk={talk} onClose={closeTalk} />}
      {sheet && <ContainerSheet items={sheet} statuses={statuses} waiting={props.canEdit && !ready} onChange={canEdit ? (no, st) => save(sheet, [no], st) : undefined} onClose={closeCntrs} />}
    </>
  )
}
