import type { ImportLine } from '../src/lib/importFiles'
import { addDays, todayIso } from '../src/lib/dates'
import { fileDate, FOLDERS, LATEST_ONLY, type FolderKey } from './rules'

const MIN = 60_000
const FUTURE_DAYS = 14 // 이보다 먼 날짜는 오타로 본다
const DOWN_MS = 30 * MIN // 폴더 접근 불가 알림까지
const RETRY_MS = 10 * MIN // 매번 다시 시도하는 동안
const SLOW_RETRY_MS = 60 * MIN // 그 뒤 간격

export type FileInfo = { name: string; path: string; mtime: number; size: number }
/** null = 폴더에 접근하지 못함(빈 폴더와 다르다) */
export type Listing = Record<FolderKey, FileInfo[] | null>
export type FileRec = { mtime: number; size: number; status: 'pending' | 'settled' | 'failed'; firstFailedAt?: number; lastTryAt?: number; notified?: boolean }
type Applied = { date: string; mtime: number }
export type FolderRec = { files: Record<string, FileRec>; applied: Applied | null }
export type State = {
  version: 1
  folders: Partial<Record<FolderKey, FolderRec>>
  down: Partial<Record<FolderKey, { since: number; notified?: boolean }>>
  loginNotifiedOn?: string
}
export type Job = { key: FolderKey; file: FileInfo; date: string }

const compare = (a: Applied, b: Applied) => a.date.localeCompare(b.date) || a.mtime - b.mtime
const order = (j: Job): Applied => ({ date: j.date, mtime: j.file.mtime })
const isDue = (r: FileRec, now: number) =>
  r.status === 'pending' || (r.status === 'failed' && (r.lastTryAt! - r.firstFailedAt! < RETRY_MS || now - r.lastTryAt! >= SLOW_RETRY_MS))

/** 폴더 목록과 지난 기록을 비교해 지금 올릴 파일을 고른다. prev는 바꾸지 않는다. */
export function plan(prev: State, listing: Listing, now: Date): { state: State; jobs: Job[]; notices: string[] } {
  const state = structuredClone(prev)
  const jobs: Job[] = []
  const notices: string[] = []
  const t = now.getTime()
  const limit = addDays(todayIso(now), FUTURE_DAYS)

  for (const key of FOLDERS) {
    const list = listing[key]
    if (!list) {
      const down = (state.down[key] ??= { since: t })
      if (t - down.since > DOWN_MS && !down.notified) {
        down.notified = true
        notices.push(`${key} 폴더에 30분 넘게 접근하지 못했어요. 회사 네트워크를 확인해 주세요`)
      }
      continue
    }
    delete state.down[key]

    const known = list.flatMap((file): Job[] => {
      const date = fileDate(key, file.name, new Date(file.mtime))
      return date ? [{ key, file, date }] : []
    })
    const old = state.folders[key]
    if (!old) { // 이 폴더를 처음 본다: 있던 파일은 올리지 않고 기준만 잡는다
      state.folders[key] = {
        files: Object.fromEntries(known.map(({ file }) => [file.path, { mtime: file.mtime, size: file.size, status: 'settled' as const }])),
        applied: known.filter((j) => j.date <= limit).map(order).sort(compare).at(-1) ?? null,
      }
      continue
    }

    const files: FolderRec['files'] = {} // 사라진 파일은 기록에서 빠진다
    state.folders[key] = { files, applied: old.applied }
    const ready: Job[] = []
    for (const job of known) {
      const { file, date } = job
      const was = old.files[file.path]
      if (!was || was.mtime !== file.mtime || was.size !== file.size) {
        files[file.path] = { mtime: file.mtime, size: file.size, status: 'pending' } // 저장 중일 수 있으니 다음 실행까지 그대로면 올린다
        continue
      }
      files[file.path] = was
      if (was.status === 'settled') continue
      if (date > limit) {
        // 대기로 둔다: 연휴 전에 미리 만든 파일이면 날짜가 가까워졌을 때 올라간다
        if (!was.notified) notices.push(`${file.name}: 파일 이름의 날짜가 너무 멀어 올리지 않았어요`)
        was.notified = true
        continue
      }
      if (was.status === 'pending') delete was.notified
      if (LATEST_ONLY.has(key) && old.applied && compare(order(job), old.applied) <= 0) {
        was.status = 'settled'
      } else if (isDue(was, t)) ready.push(job)
    }
    ready.sort((a, b) => compare(order(a), order(b)))
    jobs.push(...(LATEST_ONLY.has(key) ? ready.slice(-1) : ready))
  }
  return { state, jobs, notices }
}

/** 업로드 결과를 기록에 반영한다. error 줄이 하나라도 있으면 실패. */
export function settle(prev: State, job: Job, lines: ImportLine[], now: Date): { state: State; notices: string[] } {
  const state = structuredClone(prev)
  const folder = state.folders[job.key]!
  const rec = folder.files[job.file.path]
  const t = now.getTime()
  const errors = lines.filter((l) => l.level === 'error')
  if (errors.length) {
    rec.status = 'failed'
    rec.firstFailedAt ??= t
    rec.lastTryAt = t
    if (t - rec.firstFailedAt < RETRY_MS || rec.notified) return { state, notices: [] }
    rec.notified = true
    return { state, notices: [errors.map((l) => l.text).join('\n')] }
  }
  folder.files[job.file.path] = { mtime: rec.mtime, size: rec.size, status: 'settled' }
  if (!folder.applied || compare(order(job), folder.applied) > 0) folder.applied = order(job)
  const warnings = lines.filter((l) => l.level === 'warn')
  return { state, notices: warnings.length ? [warnings.map((l) => l.text).join('\n')] : [] }
}
