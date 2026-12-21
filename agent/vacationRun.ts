import fs from 'node:fs'
import path from 'node:path'
import { addDays, formatMD, todayIso } from '../src/lib/dates'
import type { VacationType } from '../src/vacation/calendar'
import type { Vacation } from '../src/vacation/vacations'
import type { Mail, MailBox } from './outlook'
import { writeWhole } from './state'
import { parseVacationMail, type Entry } from './vacationMail'

/** seen: 메일 ID → 받은 시각. touched: '날짜|이름' → 마지막으로 반영한 메일의 받은 시각. */
export interface VacationState {
  version: 1
  seen: Record<string, string>
  touched: Record<string, string>
  doneSlot?: string
  triedAt?: string
  loginNotifiedOn?: string
  downSince?: string
  downNotified?: boolean
  folderNotified?: boolean
  /** 달력에 보냈지만 답을 받지 못했을 수 있는 일. 다음 실행에서 이미 되어 있으면 이대로 기록하고 알린다. */
  pending?: { key: string; log: string; notice?: string }
}

export interface Calendar {
  /** 달력에 이미 있는 이름 */
  people(): Promise<string[]>
  fetch(dates: string[]): Promise<Vacation[]>
  add(v: { date: string; name: string; type: VacationType }): Promise<'ok' | 'duplicate'>
  /** 읽었을 때와 달라졌으면 false */
  remove(v: Vacation): Promise<boolean>
  change(v: Vacation, to: VacationType): Promise<boolean>
}

export interface VacationDeps {
  dir: string
  now: () => Date
  read: (skip: string[]) => MailBox
  connect: () => Promise<Calendar | 'login'>
  notify: (text: string) => void
  log: (text: string) => void
}

const SLOTS = ['14:00', '09:00']
const RETRY_MS = 10 * 60_000
const DOWN_MS = 60 * 60_000

/** 지금까지 지난 가장 최근 확인 시각. 이미 끝냈거나 방금 시도했으면 null. */
export function dueSlot(s: Pick<VacationState, 'doneSlot' | 'triedAt'>, now: Date): string | null {
  const today = todayIso(now)
  const passed = SLOTS.find((t) => t <= now.toTimeString().slice(0, 5))
  const slot = passed ? `${today} ${passed}` : `${addDays(today, -1)} ${SLOTS[0]}`
  if (s.doneSlot && s.doneSlot >= slot) return null
  const since = s.triedAt ? +now - Date.parse(s.triedAt) : -1
  return since >= 0 && since < RETRY_MS ? null : slot
}

export type Decision = 'add' | 'delete' | 'change' | 'keep' | 'ask'
export function decide(row: Vacation | undefined, e: Entry): Decision {
  if (row?.type === '일정') return 'ask'
  if (e.op === 'apply') return !row ? 'add' : row.type === e.type ? 'keep' : 'ask'
  if (e.op === 'change') return row?.type === e.from ? 'change' : row?.type === e.to ? 'keep' : 'ask'
  return !row ? 'keep' : row.type === e.type ? 'delete' : 'ask'
}

export const vacationFile = (dir: string) => path.join(dir, 'vacation-state.json')
export const saveVacationState = (dir: string, s: VacationState) => writeWhole(vacationFile(dir), JSON.stringify(s))

/** 아직 켜지 않았으면 null. 깨졌으면 던진다 — 새로 시작하면 지운 휴가가 되살아난다. */
export function loadVacationState(dir: string): VacationState | null {
  if (!fs.existsSync(vacationFile(dir))) return null
  try {
    const s = JSON.parse(fs.readFileSync(vacationFile(dir), 'utf8')) as VacationState
    if (s.version !== 1 || !s.seen || !s.touched) throw new Error('모양이 다름')
    return s
  } catch (e) {
    throw new Error('기록 파일(vacation-state.json)을 읽지 못했어요', { cause: e })
  }
}

export const mailKey = (m: Mail) => m.id || `${m.subject}|${m.received}`
export const say = (e: Entry) => `${formatMD(e.date)} ${e.name} ${e.op === 'change' ? `${e.from} → ${e.to} 변경` : e.op === 'cancel' ? `${e.type} 취소` : e.type}`

/** 휴가 폴더의 새 메일을 달력에 반영한다. 매분 불리지만 확인 시각에만 아웃룩을 읽는다. */
export async function runVacations(deps: VacationDeps): Promise<void> {
  const state = loadVacationState(deps.dir)
  if (!state) return
  const now = deps.now()
  const slot = dueSlot(state, now)
  if (!slot) return
  const save = () => saveVacationState(deps.dir, state)
  const today = todayIso(now)
  const old = +now - 61 * 86_400_000 // 읽는 범위(60일)보다 하루 길게
  for (const [id, received] of Object.entries(state.seen)) if (Date.parse(received) < old) delete state.seen[id]
  for (const key of Object.keys(state.touched)) if (key.slice(0, 10) < addDays(today, -60)) delete state.touched[key]
  state.triedAt = now.toISOString()
  save()

  const down = (what: string, e: unknown) => {
    deps.log(`${what}: ${e instanceof Error ? e.message.split('\n')[0].slice(0, 200) : String(e)}`)
    state.downSince ??= now.toISOString()
    if (!state.downNotified && +now - Date.parse(state.downSince) >= DOWN_MS) {
      state.downNotified = true
      deps.notify(`휴가 메일을 한 시간째 처리하지 못했어요 (${what})`)
    }
    save()
  }

  let box: MailBox
  try { box = deps.read(Object.keys(state.seen)) } catch (e) { return down('아웃룩이 답하지 않음', e) }
  if (box.status === 'off') return
  if (box.status === 'no-folder') {
    if (!state.folderNotified) deps.notify('아웃룩에서 휴가 폴더를 찾지 못했어요')
    state.folderNotified = true
    return save()
  }
  delete state.folderNotified

  const mails = box.mails.filter((m) => !(mailKey(m) in state.seen)).sort((a, b) => a.received.localeCompare(b.received))
  if (mails.length) {
    try {
      const calendar = await deps.connect()
      if (calendar === 'login') {
        if (state.loginNotifiedOn !== today) deps.notify('휴가 등록이 멈췄어요. 다시 로그인해 주세요')
        state.loginNotifiedOn = today
        return save()
      }
      const people = new Set(await calendar.people())
      for (const m of mails) {
        const ask = m.id ? await applyMail(m, people, calendar, state, deps, save) : ['고유 번호가 없는 메일이라 반영하지 않았어요']
        // 알림이 뜨지 못해도 찾을 수 있게 먼저 적는다
        if (ask.length) deps.log(`휴가 메일 확인 필요 ${ask.length}줄: ${m.subject} (${m.received} 받음)`)
        state.seen[mailKey(m)] = m.received
        save()
        if (ask.length) deps.notify(`휴가 메일을 확인해 주세요: ${m.subject}\n${ask.slice(0, 3).join('\n')}${ask.length > 3 ? `\n외 ${ask.length - 3}줄` : ''}`)
      }
    } catch (e) {
      return down('달력에 저장하지 못함', e)
    }
  }
  delete state.downSince
  delete state.downNotified
  state.doneSlot = slot
  save()
}

/** 분명한 줄을 달력에 반영하고, 사람이 볼 줄을 돌려준다 */
async function applyMail(m: Mail, people: Set<string>, calendar: Calendar, state: VacationState, deps: VacationDeps, save: () => void): Promise<string[]> {
  const { entries, unclear: ask } = parseVacationMail(m, people)
  const rows = entries.length ? await calendar.fetch([...new Set(entries.map((e) => e.date))]) : []
  for (const e of entries) {
    const key = `${e.date}|${e.name}`
    if (state.touched[key] > m.received) {
      ask.push(`${say(e)}: 더 나중 메일을 이미 반영했어요`)
      continue
    }
    const row = rows.find((r) => r.date === e.date && r.name === e.name)
    const what = decide(row, e)
    let done = what === 'keep'
    if (what !== 'keep' && what !== 'ask') {
      const about = `${e.date} ${e.name}`
      state.pending = e.op === 'change' ? { key, log: `휴가 변경 ${about} ${e.from} → ${e.to}`, notice: `휴가 종류를 바꿨어요: ${say(e)}` }
        : e.op === 'cancel' ? { key, log: `휴가 삭제 ${about} ${e.type}`, notice: `휴가를 달력에서 지웠어요: ${say(e)}` }
          : { key, log: `휴가 추가 ${about} ${e.type}` }
      save()
      done = e.op === 'change' ? await calendar.change(row!, e.to)
        : e.op === 'cancel' ? await calendar.remove(row!)
          : await calendar.add({ date: e.date, name: e.name, type: e.type }) === 'ok'
    }
    const sent = state.pending?.key === key ? state.pending : undefined
    if (sent) delete state.pending
    if (!done) {
      ask.push(`${say(e)}: ${row ? `달력에는 ${row.type}` : e.op === 'change' ? '달력에 없음' : '그 사이 달력이 바뀜'}`)
      continue
    }
    if (sent) {
      deps.log(sent.log)
      if (sent.notice) deps.notify(sent.notice)
    }
    state.touched[key] = m.received
    save()
  }
  return ask
}
