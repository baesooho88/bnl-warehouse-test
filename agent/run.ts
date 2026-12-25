import type { SupabaseClient } from '@supabase/supabase-js'
import { daysBetween, todayIso } from '../src/lib/dates'
import type { Kind } from '../src/domain/types'
import type { ImportLine } from '../src/lib/importFiles'
import { uploadFiles } from '../src/lib/upload'
import type { RiItem } from '../src/parsers/ri'
import { parseWorkbook } from '../src/parsers/workbook'
import type { StockItem } from '../src/parsers/stock'
import type { Remote } from '../src/storage/cloud/remote'
import type { UploadRepository } from '../src/storage/repository'
import { plan, settle, type FileInfo, type Job, type Listing } from './plan'
import type { FolderKey } from './rules'
import { loadState, saveState } from './state'

/** 휴대폰 사본 없이 서버에서 바로 읽는 저장소. 업로드는 배차를 붙일 때 출고만 읽는다. */
export function createRemoteRepo(remote: Remote): { repo: UploadRepository; setFileName: (name: string) => void } {
  let fileName = ''
  return {
    setFileName: (name) => { fileName = name },
    repo: {
      getRange: (from, to) => remote.fetchDays('출고', daysBetween(from, to)),
      async replaceDays(kind, dates, inbound, outbound) { await remote.replaceDays(kind, dates, inbound, outbound, fileName) },
    },
  }
}

export type Connection = {
  db: SupabaseClient
  remote: Remote
  saveRi: (date: string, items: RiItem[]) => Promise<void>
  saveStock: (date: string, items: StockItem[]) => Promise<void>
}
export type RunDeps = {
  dir: string
  now: () => Date
  list: () => Promise<Listing>
  /** 읽는 사이 파일이 바뀌었으면 null */
  read: (f: FileInfo) => Promise<ArrayBuffer | null>
  connect: () => Promise<Connection | 'login'>
  notify: (text: string) => void
  log: (text: string) => void
}

const failed = (name: string, e: unknown): ImportLine[] => [{ level: 'error', text: `❌ ${name}: ${e instanceof Error ? e.message : String(e)}` }]

const KIND: Partial<Record<FolderKey, Kind>> = { 북항: '입고-북항', 신항: '입고-신항', LCL: '입고-LCL', 출고: '출고', 배차: '출고' }

/** 앱의 올리기는 내용만 보고 종류를 정한다. 자동으로 올릴 때는 폴더와 내용이 맞는 것만 저장한다. */
async function upload({ key, file }: Job, data: ArrayBuffer, c: Connection): Promise<ImportLine[]> {
  const saved = new Date(file.mtime) // 연도 없는 날짜의 기준: 오래된 파일을 올해·내년 것으로 읽지 않게
  if (key === '출고' || key === '배차') {
    // 배차 탭을 넣기 전의 편집본은 앱이 출고표로 읽어 저장된 출고를 덮는다
    const book = parseWorkbook(new Uint8Array(data), file.name, saved)
    if (key === '출고' && book.dispatchLines) throw new Error('출고 폴더의 파일에 배차 탭이 있어요')
    if (key === '배차' && !book.dispatchLines) {
      // 편집본은 늘 배차 탭 없이 먼저 저장된다. 탭을 넣어 저장하면 바뀐 파일로 다시 온다
      if (book.outbound.length && book.sheets.every((s) => s.kind)) return [{ level: 'ok', text: `${file.name}: 배차 탭을 기다려요` }]
      throw new Error('배차 탭을 알아보지 못했어요')
    }
  }
  const wrong = (): never => { throw new Error(`${key} 폴더에 다른 종류의 파일이 있어요`) }
  const { repo, setFileName } = createRemoteRepo(c.remote)
  return uploadFiles([{ name: file.name, data }], {
    online: true, now: saved, setFileName,
    repo: { ...repo, replaceDays: async (kind, ...rest) => (kind === KIND[key] ? repo.replaceDays(kind, ...rest) : wrong()) },
    saveRi: async (...x) => (key === 'RI' ? c.saveRi(...x) : wrong()),
    saveStock: async (...x) => (key === '재고' ? c.saveStock(...x) : wrong()),
  })
}

/** 폴더를 한 번 살펴 새 파일과 바뀐 파일을 올린다. 작업 스케줄러가 1분마다 부른다. */
export async function runOnce(deps: RunDeps): Promise<void> {
  const before = loadState(deps.dir)
  const planned = plan(before, await deps.list(), deps.now())
  let state = planned.state
  saveState(deps.dir, state)
  planned.notices.forEach(deps.notify)
  if (!planned.jobs.length) return

  let connection: Connection | 'login' | null = null
  let offline: unknown
  try { connection = await deps.connect() } catch (e) { offline = e }
  if (connection === 'login') {
    const today = todayIso(deps.now())
    if (state.loginNotifiedOn === today) return
    saveState(deps.dir, { ...state, loginNotifiedOn: today })
    deps.log('로그인이 필요함')
    deps.notify('자동 업로드가 멈췄어요. 다시 로그인해 주세요')
    return
  }

  for (const job of planned.jobs) {
    let lines: ImportLine[]
    try {
      if (!connection) throw offline
      const data = await deps.read(job.file)
      if (!data) { deps.log(`${job.key} ${job.file.name} 저장 중이라 미룸`); continue }
      lines = await upload(job, data, connection)
    } catch (e) {
      lines = failed(job.file.name, e)
    }
    const result = settle(state, job, lines, deps.now())
    state = result.state
    saveState(deps.dir, state)
    // 경고에는 배차표 원문이 들어 있을 수 있어 로그에는 있다는 것만 남긴다
    for (const l of lines) deps.log(`${job.key} ${l.level === 'warn' ? `${job.file.name} 경고 있음` : l.text}`)
    result.notices.forEach(deps.notify)
  }
}
