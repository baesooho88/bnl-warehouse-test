import { daysBetween, todayIso } from '../src/lib/dates'
import type { ImportLine } from '../src/lib/importFiles'
import { uploadFiles } from '../src/lib/upload'
import type { RiItem } from '../src/parsers/ri'
import type { StockItem } from '../src/parsers/stock'
import type { Remote } from '../src/storage/cloud/remote'
import type { UploadRepository } from '../src/storage/repository'
import { plan, settle, type FileInfo, type Listing } from './plan'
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
      lines = await uploadFiles([{ name: job.file.name, data }], {
        online: true, now: deps.now(), ...createRemoteRepo(connection.remote), saveRi: connection.saveRi, saveStock: connection.saveStock,
      })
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
