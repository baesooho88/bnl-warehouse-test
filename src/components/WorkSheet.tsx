import { useState } from 'react'
import { workText, type WorkLine } from '../inspection/work'
import { useSheetBack } from './useSheetBack'

/** '한 작업' 칸을 누르면: 그날 그 단계를 한 B/L마다 호선·품명·박스 수. 업무보고에 붙여 넣게 글로 복사한다 */
export function WorkSheet({ title, lines, onClose }: { title: string; lines: WorkLine[]; onClose: () => void }) {
  const close = useSheetBack(onClose)
  const [message, setMessage] = useState('')
  const copy = () => navigator.clipboard.writeText(workText(title, lines)).then(() => setMessage('복사했어요. 업무보고에 붙여 넣으세요'), () => setMessage('복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요'))
  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>{title} {lines.length}건</strong>
          <button className="sheet-close" onClick={close} aria-label="닫기">✕</button>
        </header>
        <ul className="work-list">
          {lines.map((x) => (
            <li key={x.bl}>
              <span className="top"><b>{x.hull ? `호선 ${x.hull}` : '호선 없음'}</b><span>{x.boxes}박스</span></span>
              <span>{x.item ?? '(품명 없음)'}</span>
              <span className="mono muted">{x.bl}</span>
            </li>
          ))}
        </ul>
        <button className="btn primary ri-save" onClick={() => void copy()}>업무보고용으로 복사</button>
        {message && <p className="hint" role="status">{message}</p>}
      </div>
    </div>
  )
}
