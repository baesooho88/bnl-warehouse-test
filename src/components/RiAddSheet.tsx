import { useEffect, useState } from 'react'
import { addRi } from '../inspection/ri'
import { stepOf, type ProgressMap } from '../inspection/progress'
import { formatMD } from '../lib/dates'
import type { StockItem } from '../parsers/stock'
import { fetchStock, stockByEnd } from '../stock/stock'
import { supabase } from '../storage/cloud/supabase'
import { useSheetBack } from './useSheetBack'

/** 작업표에 없는 B/L을 재고에서 끝 네 자리로 찾아 오늘 RI에 넣는 창 */
export function RiAddSheet({ progress, onAdded, onClose }: { progress: ProgressMap; onAdded: () => void; onClose: () => void }) {
  const [stock, setStock] = useState<{ date: string | null; items: StockItem[] } | null>(null)
  const [end, setEnd] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [boxes, setBoxes] = useState<number | null>(null) // null이면 전량
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const close = useSheetBack(onClose)
  useEffect(() => { fetchStock(supabase).then(setStock).catch(() => setMessage('재고를 불러오지 못했어요. 인터넷을 확인해 주세요')) }, [])

  const found = stock && end.trim().length >= 4 ? stockByEnd(stock.items, end) : []
  const one = found.length === 1 ? found[0] : found.find((x) => x.bl === picked)
  const n = one && (boxes ?? one.qty)
  const before = one && progress.get(one.bl)

  async function add() {
    if (!one || !n) return
    setBusy(true)
    setMessage('')
    try {
      if (await addRi(supabase, one.bl, n)) { onAdded(); return close() }
      setMessage('이미 오늘 RI에 있는 B/L이에요')
    } catch {
      setMessage('추가하지 못했어요. 인터넷을 확인해 주세요')
    }
    setBusy(false)
  }

  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="RI에 B/L 추가" onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>오늘 RI에 B/L 추가</strong>
          <button className="sheet-close" onClick={close} aria-label="닫기">✕</button>
        </header>
        <input className="search" autoFocus autoCapitalize="characters" autoComplete="off" placeholder="B/L 끝 4자리" aria-label="B/L 끝 4자리" value={end}
          onChange={(e) => { setEnd(e.target.value); setPicked(null); setBoxes(null); setMessage('') }} />
        {!stock && !message && <p className="hint">재고 불러오는 중…</p>}
        {stock && !stock.date && <p className="hint">아직 올라온 재고 파일이 없어요</p>}
        {stock?.date && end.trim().length >= 4 && !found.length && <p className="hint">{formatMD(stock.date)} 재고에 없는 B/L이에요. 그 뒤에 들어왔으면 새 재고 파일을 올려야 찾을 수 있어요</p>}
        {found.length > 1 && <p className="hint">{found.length}건이 있어요. 하나를 골라 주세요</p>}
        {found.map((x) => (
          <button key={x.bl} className="ri-pick" aria-pressed={x === one} onClick={() => { setPicked(x.bl); setBoxes(null); setMessage('') }}>
            <b className="bl">{x.bl}</b>
            <span>{x.item ?? '(품명 없음)'}</span>
            <span className="muted">{[x.project && `호선 ${x.project}`, x.location, `재고 ${x.qty}박스`].filter(Boolean).join(' · ')}</span>
          </button>
        ))}
        {one && (
          <>
            {before && stepOf(before) === null && <p className="hint">전에 RI를 끝낸 B/L이에요. 추가하면 완료로 보이고, 다시 하려면 카드에서 되돌리기를 누르세요</p>}
            <div className="ri-count" role="group" aria-label="검사할 박스 수">
              <span className="ri-count-name">검사할 박스 수</span>
              <button className="btn" aria-label="1박스 빼기" disabled={!n || n <= 1} onClick={() => setBoxes(n! - 1)}>−</button>
              <input aria-label="검사할 박스 수" inputMode="numeric" value={n || ''} onFocus={(e) => e.target.select()}
                onChange={(e) => setBoxes(Math.min(one.qty, Number(e.target.value.replace(/\D/g, ''))))} />
              <button className="btn" aria-label="1박스 더하기" disabled={n === one.qty} onClick={() => setBoxes((n ?? 0) + 1)}>＋</button>
            </div>
            <button className="btn primary ri-save" disabled={busy || !n} onClick={() => void add()}>{busy ? '추가 중…' : '추가'}</button>
          </>
        )}
        {message && <p className="sheet-msg" role="alert">{message}</p>}
      </div>
    </div>
  )
}
