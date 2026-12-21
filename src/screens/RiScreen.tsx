import { useCallback, useEffect, useRef, useState } from 'react'
import { DateNav } from '../components/DateNav'
import { MorphFace, type MorphState } from '../components/motion'
import { RiSheet } from '../components/RiSheet'
import { saveProgress } from '../inspection/inspections'
import { riTarget, setCount, STEPS, stepLabel, stepOf, undoLast, withTarget, type Progress } from '../inspection/progress'
import { fetchRi, latestRiDate, onRiChange } from '../inspection/ri'
import { useInspections } from '../inspection/useInspections'
import { addDays, todayIso } from '../lib/dates'
import { mergeRiRows, riQty, riWms, type RiItem } from '../parsers/ri'
import { supabase } from '../storage/cloud/supabase'

const time = (iso: string) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** RI: 관리자가 올린 RI 작업표만(B/L 하나에 카드 하나). 박스해체 → 검사 → 재포장 진행은 B/L 단위라 날짜가 바뀌어도 이어지고, 모두에게 바로 반영된다(알림은 없음). */
export function RiScreen({ swipeRef }: { swipeRef: { current: ((dir: 1 | -1) => void) | null } }) {
  const [date, setDate] = useState<string | null>(null)
  useEffect(() => {
    swipeRef.current = (dir) => setDate((d) => d && addDays(d, dir))
    return () => { swipeRef.current = null }
  }, [swipeRef])
  const [items, setItems] = useState<RiItem[] | null>(null)
  const { progress, reload } = useInspections()
  // 저장 중이거나 막 저장한 B/L. '완료'가 보이는 동안은 카드를 제자리(wasDone)에 두고, 끝나면 옮긴다
  const [phase, setPhase] = useState<Record<string, { wasDone: boolean; state: MorphState }>>({})
  const movedAt = useRef(0)
  const [sheet, setSheet] = useState<{ bl: string; value: Progress } | null>(null) // '일부만' 팝업
  const closeSheet = useCallback(() => setSheet(null), [])
  const [message, setMessage] = useState('')

  // 처음엔 가장 최근 작업표 날짜로(없으면 오늘)
  useEffect(() => {
    const today = todayIso(new Date())
    latestRiDate(supabase).then((d) => setDate((cur) => cur ?? d ?? today)).catch(() => setDate((cur) => cur ?? today))
  }, [])

  const loadRi = useCallback(() => {
    if (!date) return
    fetchRi(supabase, date).then(setItems).catch(() => { setItems([]); setMessage('RI 작업표를 불러오지 못했어요. 인터넷을 확인해 주세요') })
  }, [date])
  useEffect(loadRi, [loadRi])
  useEffect(() => onRiChange(supabase, loadRi), [loadRi])

  /** 큰 버튼: 지금 단계를 모두 끝낸다. 다 끝난 카드에서는 마지막 단계를 되돌린다 */
  async function advance(bl: string, p: Progress) {
    if (Date.now() - movedAt.current < 400) return // 카드가 막 옮겨진 순간의 누름은 다른 B/L을 누른 것일 수 있다
    const step = stepOf(p)
    const show = (state: MorphState) => setPhase((x) => ({ ...x, [bl]: { wasDone: step === null, state } }))
    show('busy')
    setMessage('')
    try {
      await saveProgress(supabase, bl, step === null ? undoLast(p) : setCount(p, step, p.total))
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
      await saveProgress(supabase, bl, p)
      await reload()
      movedAt.current = Date.now()
      return true
    } catch {
      return false
    }
  }

  const card = (key: string, bl: string, p: Progress, body: React.ReactNode, side: string[], note: string | null) => {
    const step = stepOf(p)
    const state = phase[bl]?.state ?? 'idle'
    return (
      <div key={key} className={`card ri-card${step === null ? ' ri-ok' : ''}`}>
        <div className="card-row">
          <div className="card-main">
            <div className="top">
              {step === null ? <span className="badge ok">완료{p.doneAt && ` ${time(p.doneAt)}`}</span> : <span className="badge inspect">{stepLabel(p)}</span>}
              <b className="bl">{bl}</b>
            </div>
            {body}
          </div>
          {side.length > 0 && <div className="cntr-list">{side.map((s) => <span key={s} className="cntr">{s}</span>)}</div>}
        </div>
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
          {step !== null && <button className="btn" disabled={state !== 'idle'} onClick={() => { if (Date.now() - movedAt.current >= 400) setSheet({ bl, value: p }) }}>일부만</button>}
          <button className={`btn morph${step === null ? '' : ' primary'}`} data-state={state} disabled={state !== 'idle'} onClick={() => void advance(bl, p)}>
            <MorphFace state={state} label={step === null ? '되돌리기' : `${STEPS[step].short} 완료`} />
          </button>
        </div>
      </div>
    )
  }

  if (date === null || items === null) return <main className="empty">불러오는 중…</main>

  // 분류 없이 한 목록. 진행이 B/L 단위라 같은 B/L 여러 줄은 카드 하나로, 아직 안 끝난 것 먼저
  const byBl = new Map<string, RiItem[]>()
  for (const x of items) byBl.set(x.bl, [...(byBl.get(x.bl) ?? []), x])
  const cards = [...byBl].map(([bl, rows]) => ({ bl, rows, p: withTarget(progress.get(bl), riTarget(rows)) }))
  const last = (c: (typeof cards)[number]) => Number(phase[c.bl]?.wasDone ?? stepOf(c.p) === null)
  cards.sort((a, b) => last(a) - last(b))
  const at = (step: number | null) => cards.filter((c) => stepOf(c.p) === step).length

  return (
    <>
      <DateNav date={date} onChange={setDate} />
      {items.length ? (
        <section className="summary" aria-label="요약">
          <div className="row"><span>RI 작업 <b>{cards.length}</b> (완료 <b>{at(null)}</b>)</span></div>
          <div className="row sub">{STEPS.map((s, i) => <span key={s.name}>{s.short} 남음 <b>{at(i)}</b></span>)}</div>
        </section>
      ) : <p className="empty">이 날짜에는 RI 작업이 없어요</p>}
      {message && <p className="sheet-msg" role="alert">{message}</p>}

      <div className="ri-grid">
      {cards.map(({ bl, rows, p }) => card(`ri${rows[0].idx}`, bl, p, mergeRiRows(rows).map((x) => (
        <div key={x.idx}>
          <div className="item">{x.item ?? '(품명 없음)'}</div>
          <div className="meta">{[x.riLocation && `준비 위치 ${x.riLocation}`, x.hull && `호선 ${x.hull}`, x.po && `PO ${x.po}`, riQty(x.qtyText), x.box !== 'ALL' && x.box].filter(Boolean).join(' · ')}</div>
          {(x.presWork || x.presReport) && <div className="meta">PRESERVATION {[x.presWork && `작업필요 ${x.presWork}`, x.presReport && `REPORT ${x.presReport}`].filter(Boolean).join(' · ')}</div>}
        </div>
      )), [...new Set(rows.flatMap((x) => riWms(x.wms)))], [...new Set(rows.map((x) => x.note).filter(Boolean))].join(' / ') || null))}
      </div>
      {sheet && <RiSheet bl={sheet.bl} value={sheet.value} onSave={(p) => saveCounts(sheet.bl, p)} onClose={closeSheet} />}
    </>
  )
}
