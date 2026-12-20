import { useEffect, useState } from 'react'
import { formatMD } from '../lib/dates'
import type { ImportLine } from '../lib/importFiles'
import { saveRi } from '../inspection/ri'
import { saveStock, stockSummary } from '../stock/stock'
import { uploadFiles } from '../lib/upload'
import { repo, setCurrentFileName } from '../repo'
import { supabase } from '../storage/cloud/supabase'
import type { Coverage } from '../storage/repository'
import type { Kind } from '../domain/types'
import { MorphFace, type MorphState } from '../components/motion'

const LABEL: Record<Kind, string> = { '입고-북항': '북항', '입고-신항': '신항', '입고-LCL': 'LCL', 출고: '출고' }

export function UploadScreen({ onDataChanged, dataVersion }: { onDataChanged: () => void; dataVersion: number }) {
  const [state, setState] = useState<MorphState>('idle')
  const busy = state === 'busy'
  // '완료'는 잠깐만 보이고 다시 '파일 선택'으로
  useEffect(() => {
    if (state !== 'ok') return
    const t = setTimeout(() => setState('idle'), 1800)
    return () => clearTimeout(t)
  }, [state])
  const [lines, setLines] = useState<ImportLine[]>([])
  const [coverage, setCoverage] = useState<Record<Kind, Coverage | null> | null>(null)

  const [stock, setStock] = useState<{ date: string; count: number } | null | undefined>(undefined)

  useEffect(() => { repo.coverage().then(setCoverage) }, [dataVersion])
  useEffect(() => { stockSummary(supabase).then(setStock).catch(() => setStock(undefined)) }, [dataVersion])

  async function onFiles(picked: File[]) {
    if (!picked.length) return
    setState('busy')
    let ok = false
    setLines([])
    try {
      // 저장 공간이 부족해도 Chrome이 데이터를 지우지 않도록 요청 (거절돼도 계속 진행)
      await navigator.storage?.persist?.().catch(() => false)
      const files = await Promise.all(picked.map(async (f) => ({ name: f.name, data: await f.arrayBuffer() })))
      const result = await uploadFiles(files, {
        online: navigator.onLine,
        repo,
        now: new Date(),
        setFileName: setCurrentFileName,
        saveRi: (date, items) => saveRi(supabase, date, items),
        saveStock: (date, items) => saveStock(supabase, date, items),
      })
      setLines(result)
      ok = !result.some((l) => l.level === 'error')
      onDataChanged()
    } catch (e) {
      setLines([{ level: 'error', text: `❌ 처리하지 못했어요 (${e instanceof Error ? e.message : String(e)})` }])
    } finally {
      setState(ok ? 'ok' : 'idle')
    }
  }

  return (
    <>
      <h1 className="screen-title">엑셀 올리기</h1>
      <p className="hint">북항·신항·LCL 보세운송현황, 한화오션 출하요청서, RI 준비자재, 재고 현황(파일 이름 예: 11.12.xlsx) 최신 파일을 한 번에 골라 주세요. 같은 날짜는 새 파일 내용으로 바뀌고, 직원 앱에 바로 반영돼요.</p>
      <label className="btn primary file-btn morph" data-state={state}>
        <MorphFace state={state} label="파일 선택" />
        <input type="file" multiple disabled={busy}
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            // 같은 파일을 다시 고를 수 있게 칸을 비우기 전에 목록을 복사해 둔다
            const picked = [...(e.target.files ?? [])]
            e.target.value = ''
            void onFiles(picked)
          }} />
      </label>
      {busy && <p className="hint" role="status">처리 중…</p>}
      {lines.length > 0 && (
        <ul className="results" aria-live="polite">
          {lines.map((l, i) => <li key={i} className={l.level}>{l.text}</li>)}
        </ul>
      )}
      <h2 className="section-title">저장 현황</h2>
      <dl className="fields">
        {(Object.keys(LABEL) as Kind[]).map((k) => {
          const c = coverage?.[k]
          return (
            <div key={k}>
              <dt>{LABEL[k]}</dt>
              <dd>{c ? `${formatMD(c.from)}~${formatMD(c.to)} (${c.days}일)` : '없음'}</dd>
            </div>
          )
        })}
        <div>
          <dt>재고</dt>
          <dd>{stock ? `${formatMD(stock.date)} 기준 (${stock.count}건)` : stock === null ? '없음' : '…'}</dd>
        </div>
      </dl>
    </>
  )
}
