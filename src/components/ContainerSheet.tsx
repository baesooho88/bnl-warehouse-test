import { useState } from 'react'
import type { Inbound } from '../domain/types'
import type { ContainerStatus } from '../inbound/containerStatus'
import { containerStates } from '../lib/inboundGroups'
import { CNTR_CLASS } from './InboundCard'
import { useSheetBack } from './useSheetBack'

/** 지게차용 창: 그 카드의 컨테이너가 모두 큰 칸으로. 누르면 입고됨, 다시 누르면 물어보고 되돌린다. 반입은 카드에서 */
export function ContainerSheet({ items, statuses, waiting, onChange, onClose }: {
  items: Inbound[]; statuses: Map<string, ContainerStatus>; waiting: boolean; onChange?: (no: string, status: ContainerStatus) => Promise<string>; onClose: () => void
}) {
  const close = useSheetBack(onClose)
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const [message, setMessage] = useState('')
  const list = [...containerStates(items, statuses)]
  const title = items.length > 1 ? `같은 컨테이너 B/L ${items.length}건` : items[0].bl
  const press = async (no: string, st: ContainerStatus) => {
    if (!onChange) return
    if (st === '반입됨') return setMessage('반입까지 끝난 컨테이너예요')
    if (st === '입고됨' && !window.confirm(`${no} 입고를 되돌릴까요?`)) return
    setMessage('')
    setBusy((s) => new Set(s).add(no))
    setMessage(await onChange(no, st === '입고됨' ? '입고예정' : '입고됨'))
    setBusy((s) => { const n = new Set(s); n.delete(no); return n })
  }
  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`${title} 컨테이너`} onClick={(e) => e.stopPropagation()}>
        <header>
          <div><strong>{title}</strong><div className="muted">입고 {list.filter(([, st]) => st !== '입고예정').length} / {list.length}대</div></div>
          <button className="sheet-close" onClick={close} aria-label="닫기">✕</button>
        </header>
        <div className="cntr-tiles">
          {list.map(([no, st]) => (
            <button key={no} className={`cntr-tile s-${CNTR_CLASS[st]}`} disabled={!onChange || busy.has(no)} onClick={() => void press(no, st)}>
              <span className="mono">{no}</span>
              <b>{busy.has(no) ? '저장 중…' : st === '입고예정' ? (onChange ? '누르면 입고' : st) : `✓ ${st}`}</b>
            </button>
          ))}
        </div>
        {waiting && <p className="sheet-msg" role="status">상태를 아직 불러오지 못해 누를 수 없어요. 인터넷을 확인해 주세요</p>}
        {message && <p className="sheet-msg" role="alert">{message}</p>}
      </div>
    </div>
  )
}
