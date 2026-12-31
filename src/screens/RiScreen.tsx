import { useCallback, useEffect, useRef, useState } from 'react'
import { useComments } from '../comments/useComments'
import { CommentLines, CommentSheet } from '../components/Comments'
import { DateNav } from '../components/DateNav'
import { Icon } from '../components/icons'
import { MorphFace, Odometer, type MorphState } from '../components/motion'
import { RiAddSheet } from '../components/RiAddSheet'
import { RiSheet } from '../components/RiSheet'
import { WorkSheet } from '../components/WorkSheet'
import { saveProgress } from '../inspection/inspections'
import { riTarget, setCount, STEPS, stepLabel, stepOf, undoLast, withTarget, type Progress } from '../inspection/progress'
import { onRiChange, removeRi } from '../inspection/ri'
import { useInspections } from '../inspection/useInspections'
import { fetchRiDay, firstRiDate, hasRi, workLines, workSums, type RiWork } from '../inspection/work'
import { formatMD, formatStamp, stepWorkday, todayIso } from '../lib/dates'
import { riDay } from '../lib/dayMemory'
import { mergeRiRows, riQty, riWms, type RiItem } from '../parsers/ri'
import { supabase } from '../storage/cloud/supabase'

// 입출고처럼 토·일을 건너뛴다(그 주말에 작업표나 한 작업이 있으면 보여 줌, 인터넷이 끊겨 모르면 건너뜀)
const stepRi = (d: string, dir: 1 | -1) => stepWorkday(d, dir, (x) => hasRi(supabase, x).catch(() => false))

const WORK_ICONS = ['해체', 'RI', '재포장'] as const

/** RI: 관리자가 올린 RI 작업표만(B/L 하나에 카드 하나). 박스해체 → 검사 → 재포장 진행은 B/L 단위라 날짜가 바뀌어도 이어지고, 모두에게 바로 반영된다(알림은 없음). 지난 작업표의 B/L은 마지막으로 작업한 날의 화면으로 옮겨 간다. */
export function RiScreen({ swipeRef }: { swipeRef: { current: ((dir: 1 | -1) => void) | null } }) {
  const [date, setDate] = useState(riDay.kept)
  const changeDate = useCallback((d: string) => { riDay.keep(d); setDate(d) }, [])
  useEffect(() => {
    swipeRef.current = (dir) => { if (date) void stepRi(date, dir).then(changeDate) }
    return () => { swipeRef.current = null }
  }, [swipeRef, date, changeDate])
  const [data, setData] = useState<{ date: string; items: RiItem[]; work: RiWork[]; workRows: RiItem[] } | null>(null)
  const { progress, reload } = useInspections()
  const { comments } = useComments(data?.items.map((x) => x.bl) ?? [])
  const [talk, setTalk] = useState<string | null>(null) // 코멘트 창을 연 B/L
  const closeTalk = useCallback(() => setTalk(null), [])
  // 저장 중이거나 막 저장한 B/L. '완료'가 보이는 동안은 카드를 제자리(wasDone)에 두고, 끝나면 옮긴다
  const [phase, setPhase] = useState<Record<string, { wasDone: boolean; state: MorphState }>>({})
  const movedAt = useRef(0)
  const [sheet, setSheet] = useState<{ bl: string; value: Progress } | null>(null) // '일부만' 팝업
  const closeSheet = useCallback(() => setSheet(null), [])
  const [listed, setListed] = useState<number | null>(null) // 누른 '한 작업' 칸(단계)
  const closeList = useCallback(() => setListed(null), [])
  const [adding, setAdding] = useState(false) // 'B/L 추가' 창
  const closeAdd = useCallback(() => setAdding(false), [])
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('') // 방금 저장한 B/L이 다른 날짜로 옮겨 갔을 때
  const savedBl = useRef<string | null>(null)

  useEffect(() => {
    const today = todayIso(new Date())
    firstRiDate(supabase, today).catch(() => today).then((d) => setDate((cur) => cur ?? d))
  }, [])

  const loads = useRef(0)
  const loadRi = useCallback(() => {
    if (!date) return
    const n = ++loads.current
    fetchRiDay(supabase, date).then((d) => {
      if (n !== loads.current) return // 그 사이 날짜를 넘겼거나 더 새로 읽고 있다
      setData({ date, ...d })
      const bl = savedBl.current
      savedBl.current = null
      if (bl && !d.items.some((x) => x.bl === bl)) setNotice(date < todayIso(new Date()) ? `${bl} 건을 오늘 화면으로 옮겼어요` : `${bl} 건은 원래 작업표 날짜로 돌아갔어요`)
    }).catch(() => {
      if (n !== loads.current) return
      setData((cur) => (cur?.date === date ? cur : { date, items: [], work: [], workRows: [] })) // 다시 읽다 끊긴 것이면 보던 것을 둔다
      setMessage('RI 작업표를 불러오지 못했어요. 인터넷을 확인해 주세요')
    })
  }, [date])
  // 진행이 바뀌면 그날 작업량과 보일 날짜도 바뀐다. '완료'가 보이는 동안은 기다렸다가 옮긴다
  const idle = !Object.keys(phase).length
  useEffect(() => { if (idle) loadRi() }, [loadRi, progress, idle])
  useEffect(() => setNotice(''), [date])
  useEffect(() => onRiChange(supabase, loadRi), [loadRi])

  /** 큰 버튼: 지금 단계를 모두 끝낸다. 다 끝난 카드에서는 마지막 단계를 되돌린다 */
  async function advance(bl: string, p: Progress) {
    if (Date.now() - movedAt.current < 400) return // 카드가 막 옮겨진 순간의 누름은 다른 B/L을 누른 것일 수 있다
    const step = stepOf(p)
    const show = (state: MorphState) => setPhase((x) => ({ ...x, [bl]: { wasDone: step === null, state } }))
    show('busy')
    setMessage('')
    setNotice('')
    try {
      await saveProgress(supabase, bl, step === null ? undoLast(p) : setCount(p, step, p.total))
      savedBl.current = bl
      await reload() // 다음 단계가 보인 뒤에 버튼을 풀어 준다
      if (step !== null) {
        show('ok')
        await new Promise((r) => setTimeout(r, 900))
      }
      movedAt.current = Date.now()
    } catch {
      setMessage('저장하지 못했어요. 인터넷을 확인해 주세요')
    } finally {
      setPhase((x) => { const rest = { ...x }; delete rest[bl]; return rest })
    }
  }

  async function saveCounts(bl: string, p: Progress) {
    try {
      setNotice('')
      await saveProgress(supabase, bl, p)
      savedBl.current = bl
      await reload()
      movedAt.current = Date.now()
      return true
    } catch {
      return false
    }
  }

  async function remove(day: string, bl: string) {
    if (!window.confirm(`${bl} 카드를 뺄까요?`)) return
    setMessage('')
    try {
      if (!(await removeRi(supabase, day, bl))) setMessage('이미 작업을 시작해서 뺄 수 없어요')
      loadRi()
    } catch {
      setMessage('빼지 못했어요. 인터넷을 확인해 주세요')
    }
  }

  const card = (key: string, bl: string, p: Progress, body: React.ReactNode, side: string[], note: string | null, from: string | null, onRemove?: () => void) => {
    const step = stepOf(p)
    const state = phase[bl]?.state ?? 'idle'
    return (
      <div key={key} className={`card ri-card${step === null ? ' ri-ok' : ''}`}>
        <button className="card-row ri-open" aria-haspopup="dialog" onClick={() => setTalk(bl)}>
          <div className="card-main">
            <div className="top">
              {step === null ? <span className="badge ok">완료{p.doneAt && ` ${formatStamp(p.doneAt)}`}</span> : <span className="badge inspect">{stepLabel(p)}</span>}
              <b className="bl">{bl}</b>
              {from && <span className="ri-from">{from}</span>}
            </div>
            {body}
          </div>
          {side.length > 0 && <div className="cntr-list">{side.map((s) => <span key={s} className="cntr">{s}</span>)}</div>}
        </button>
        {note && <div className="note-box"><b>비고</b> {note}</div>}
        <ol className="ri-steps">
          {STEPS.map(({ name }, i) => {
            const none = i === 2 && p.noRepack
            const full = !none && p.counts[i] >= p.total
            return (
              <li key={name} className={i === step ? 'now' : undefined}>
                <span className="ri-step-name">{name}</span>
                <span className="ri-step-n">{none ? '없음' : `${p.counts[i]}/${p.total}${full ? ' ✓' : ''}`}</span>
                <span className="ri-step-bar" aria-hidden><i style={{ transform: `scaleX(${none ? 0 : p.counts[i] / p.total})` }} /></span>
              </li>
            )
          })}
        </ol>
        <div className="ri-actions">
          {onRemove && <button className="btn ri-remove" disabled={state !== 'idle'} onClick={onRemove}>빼기</button>}
          {step !== null && <button className="btn" disabled={state !== 'idle'} onClick={() => { if (Date.now() - movedAt.current >= 400) setSheet({ bl, value: p }) }}>일부만</button>}
          <button className={`btn morph${step === null ? '' : ' primary'}`} data-state={state} disabled={state !== 'idle'} onClick={() => void advance(bl, p)}>
            <MorphFace state={state} label={step === null ? '되돌리기' : `${STEPS[step].short} 완료`} />
          </button>
        </div>
        <CommentLines list={comments.get(bl) ?? []} onClick={() => setTalk(bl)} />
      </div>
    )
  }

  if (date === null || data === null) return <main className="empty">불러오는 중…</main>
  const { date: shown, items, work, workRows } = data // 날짜를 넘기고 새로 읽는 동안은 앞 날짜 것이 보인다

  // 분류 없이 한 목록. 진행이 B/L 단위라 같은 B/L 여러 줄은 카드 하나로, 아직 안 끝난 것 먼저
  const byBl = new Map<string, RiItem[]>()
  for (const x of items) byBl.set(x.bl, [...(byBl.get(x.bl) ?? []), x])
  const cards = [...byBl].map(([bl, rows]) => ({ bl, rows, p: withTarget(progress.get(bl), riTarget(rows)) }))
  const last = (c: (typeof cards)[number]) => Number(phase[c.bl]?.wasDone ?? stepOf(c.p) === null)
  cards.sort((a, b) => last(a) - last(b))
  const at = (step: number | null) => cards.filter((c) => stepOf(c.p) === step).length

  const day = shown === todayIso(new Date()) ? '오늘' : `${formatMD(shown)}에`

  return (
    <>
      <DateNav date={date} onChange={changeDate} step={stepRi} />
      {(items.length > 0 || work.length > 0) && (
        <section className="todo" aria-label={`${day} 한 작업`}>
          <h2>{day} 한 작업</h2>
          <div className="todo-grid tiles-3">
            {workSums(work).map((w, i) => (
              <button key={STEPS[i].name} className="todo-tile" aria-haspopup="dialog" disabled={!w.bls} onClick={() => setListed(i)}>
                <Icon name={WORK_ICONS[i]} />
                <b><Odometer value={w.bls} /> <small>B/L</small></b>
                <span>{STEPS[i].short} {w.boxes}박스</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <button className="btn ri-add" aria-haspopup="dialog" onClick={() => setAdding(true)}>＋ B/L 추가</button>
      {items.length ? (
        <p className="in-sum">RI 작업 {cards.length} · 완료 {at(null)} · 남음: {STEPS.map((s, i) => `${s.short} ${at(i)}`).join(', ')}</p>
      ) : <p className="empty">이 날짜에는 RI 작업이 없어요</p>}
      {notice && <p className="hint" role="status">{notice}</p>}
      {message && <p className="sheet-msg" role="alert">{message}</p>}

      <div className="ri-grid">
      {cards.map(({ bl, rows, p }) => card(bl, bl, p, mergeRiRows(rows).map((x) => (
        <div key={x.idx}>
          <div className="item">{x.item ?? '(품명 없음)'}</div>
          <div className="meta">{[x.riLocation && `준비 위치 ${x.riLocation}`, x.hull && `호선 ${x.hull}`, x.po && `PO ${x.po}`, riQty(x.qtyText), x.box !== 'ALL' && x.box].filter(Boolean).join(' · ')}</div>
          {(x.presWork || x.presReport) && <div className="meta">PRESERVATION {[x.presWork && `작업필요 ${x.presWork}`, x.presReport && `REPORT ${x.presReport}`].filter(Boolean).join(' · ')}</div>}
        </div>
      )), [...new Set(rows.flatMap((x) => riWms(x.wms)))], [...new Set(rows.map((x) => x.note).filter(Boolean))].join(' / ') || null, rows[0].added ? '직접 추가' : rows[0].baseDate === shown ? null : `${formatMD(rows[0].baseDate)} 작업표`,
      // 넣은 날부터 한 작업이 없을 때만(서버도 다시 본다)
      rows[0].added && rows[0].baseDate === shown && !work.some((w) => w.bl === bl) ? () => void remove(shown, bl) : undefined))}
      </div>
      {listed !== null && <WorkSheet title={`${formatMD(shown)} RI ${STEPS[listed].name}`} lines={workLines(work, listed, workRows)} onClose={closeList} />}
      {talk && <CommentSheet talk={{ keys: [talk], title: talk }} onClose={closeTalk} />}
      {adding && <RiAddSheet progress={progress} onAdded={() => { changeDate(todayIso(new Date())); loadRi() }} onClose={closeAdd} />}
      {sheet && <RiSheet bl={sheet.bl} value={sheet.value} onSave={(p) => saveCounts(sheet.bl, p)} onClose={closeSheet} />}
    </>
  )
}
