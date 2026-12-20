import { useEffect, useRef, useState } from 'react'
import { setCount, STEPS, stepOf, type Progress } from '../inspection/progress'

/** '일부만' 팝업: 단계마다 끝낸 박스 수를 맞춘다. 잘못 누른 것을 고치는 곳이기도 하다 */
export function RiSheet({ bl, value, onSave, onClose }: { bl: string; value: Progress; onSave: (p: Progress) => Promise<boolean>; onClose: () => void }) {
  const [p, setP] = useState(value)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  // 휴대폰 뒤로가기 버튼으로 팝업만 닫는다 (VacationSheet와 같은 방식)
  useEffect(() => {
    if (!history.state?.sheet) history.pushState({ sheet: true }, '')
    const onPop = () => onClose()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [onClose])
  const closing = useRef(false)
  const close = () => {
    if (closing.current) return
    closing.current = true
    history.back()
  }

  async function save() {
    setBusy(true)
    setFailed(false)
    if (await onSave(p)) return close()
    setFailed(true)
    setBusy(false)
  }

  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`${bl} 끝낸 박스 수`} onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>{bl} · {p.total}박스</strong>
          <button className="sheet-close" onClick={close} aria-label="닫기">✕</button>
        </header>
        <p className="hint">단계마다 지금까지 끝낸 박스 수를 맞춰 주세요</p>
        {STEPS.map(({ name }, i) => (
          <div key={name} className="ri-count" role="group" aria-label={name}>
            <span className="ri-count-name">{i + 1}. {name}</span>
            {i === 2 && p.noRepack ? <span className="muted">없음</span> : (
              <>
                <button className="btn" aria-label={`${name} 1박스 빼기`} disabled={p.counts[i] === 0} onClick={() => setP(setCount(p, i, p.counts[i] - 1))}>−</button>
                <input aria-label={`${name} 끝낸 박스 수`} inputMode="numeric" value={p.counts[i]} onFocus={(e) => e.target.select()}
                  onChange={(e) => setP(setCount(p, i, Number(e.target.value.replace(/\D/g, ''))))} />
                <button className="btn" aria-label={`${name} 1박스 더하기`} disabled={p.counts[i] === p.total} onClick={() => setP(setCount(p, i, p.counts[i] + 1))}>＋</button>
                <button className="btn" disabled={p.counts[i] === p.total} onClick={() => setP(setCount(p, i, p.total))}>전부</button>
              </>
            )}
          </div>
        ))}
        <label className="ri-norepack">
          <input type="checkbox" checked={p.noRepack} onChange={(e) => setP({ ...p, noRepack: e.target.checked, counts: [p.counts[0], p.counts[1], 0] })} />
          재포장 없음 (검사까지 끝나면 완료)
        </label>
        <button className="btn primary ri-save" disabled={busy} onClick={() => void save()}>{stepOf(p) === null ? '저장 (RI 완료)' : '저장'}</button>
        {failed && <p className="sheet-msg" role="alert">저장하지 못했어요. 인터넷을 확인해 주세요</p>}
      </div>
    </div>
  )
}
