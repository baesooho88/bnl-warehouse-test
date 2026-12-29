import { addDays, formatDay, todayIso } from '../lib/dates'
import { slideIn } from '../lib/swipe'

/** step: 화살표로 넘길 날짜(입출고·RI는 주말 건너뛰기). 없으면 하루씩. 📅로 고른 날짜는 그대로. */
export function DateNav({ date, onChange, step }: { date: string; onChange: (d: string) => void; step?: (d: string, dir: 1 | -1) => Promise<string> }) {
  const go = (el: HTMLElement, dir: 1 | -1) => {
    if (!step) { onChange(addDays(date, dir)); slideIn(el, dir); return }
    void step(date, dir).then((d) => { onChange(d); slideIn(el, dir) })
  }
  const today = todayIso(new Date())
  return (
    <div className="datenav">
      <button className="arrow" aria-label="전날" onClick={(e) => go(e.currentTarget, -1)}>◀</button>
      <label className="day">
        {formatDay(date)} 📅
        <input type="date" aria-label="날짜 선택" value={date} onChange={(e) => {
          const d = e.target.value
          if (!d || d === date) return
          onChange(d)
          slideIn(e.currentTarget, d > date ? 1 : -1) // ISO 날짜는 문자열 비교로 앞뒤가 맞다
        }} />
      </label>
      <button className="today" disabled={date === today} onClick={(e) => { onChange(today); slideIn(e.currentTarget, today > date ? 1 : -1) }}>오늘</button>
      <button className="arrow" aria-label="다음날" onClick={(e) => go(e.currentTarget, 1)}>▶</button>
    </div>
  )
}
