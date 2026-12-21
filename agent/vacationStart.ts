import fs from 'node:fs'
import { formatMD, todayIso } from '../src/lib/dates'
import type { VacationType } from '../src/vacation/calendar'
import type { Vacation } from '../src/vacation/vacations'
import type { Mail } from './outlook'
import { writeWhole } from './state'
import { parseVacationMail, type Entry } from './vacationMail'
import { decide, mailKey, say, type Calendar, type VacationState } from './vacationRun'

export interface Preview {
  made: string
  rows: { date: string; name: string; type: VacationType }[]
  seen: Record<string, string>
  touched: Record<string, string>
}

/** 지금까지의 메일을 받은 순서대로 모두 반영했을 때, 오늘 이후 달력에 없는 휴가를 찾는다. 아무것도 저장하지 않는다. */
export function preview(mails: Mail[], calendar: Vacation[], now: Date, people: Set<string>): { preview: Preview; clear: number; unclear: { subject: string; lines: string[] }[]; differs: string[] } {
  const seen: Record<string, string> = {}
  const touched: Record<string, string> = {}
  const unclear: { subject: string; lines: string[] }[] = []
  const last = new Map<string, { entry: Entry; row?: Vacation }>()
  let clear = 0
  for (const m of [...mails].sort((a, b) => a.received.localeCompare(b.received))) {
    seen[mailKey(m)] = m.received
    const r = m.id ? parseVacationMail(m, people) : { entries: [], unclear: ['고유 번호가 없는 메일'] }
    const lines = [...r.unclear]
    for (const e of r.entries) {
      const key = `${e.date}|${e.name}`
      const row = last.get(key)?.row
      const what = decide(row, e)
      if (what === 'ask') { lines.push(`${say(e)}: ${row ? `앞선 메일은 ${row.type}` : '앞선 신청 메일이 없음'}`); continue }
      const type = e.op === 'change' ? e.to : e.type
      last.set(key, { entry: e, row: e.op === 'cancel' ? undefined : { id: 0, date: e.date, name: e.name, type, time: null } })
      touched[key] = m.received
    }
    if (lines.length) unclear.push({ subject: m.subject, lines })
    else clear++
  }

  const rows: Preview['rows'] = []
  const differs: string[] = []
  for (const { entry: { date, name }, row } of [...last.values()].sort((a, b) => a.entry.date.localeCompare(b.entry.date))) {
    if (date < todayIso(now)) continue
    const had = calendar.find((v) => v.date === date && v.name === name)
    if (!had && row) rows.push({ date, name, type: row.type as VacationType })
    else if (had && had.type !== row?.type) differs.push(`${formatMD(date)} ${name}: 달력에는 ${had.type}, 메일은 ${row?.type ?? '취소'}`)
  }
  return { preview: { made: now.toISOString(), rows, seen, touched }, clear, unclear, differs }
}

/** 목록에서 뺄 번호(1부터)만 빼고 달력에 넣는다. 중간에 끊겨도 다시 실행하면 이어진다. */
export async function start(p: Preview, except: number[], calendar: Pick<Calendar, 'add'>, now: Date): Promise<VacationState> {
  if (Math.abs(+now - Date.parse(p.made)) > 86_400_000) throw new Error('만든 지 하루가 지난 목록이에요. 확인부터 다시 해 주세요')
  const bad = except.filter((n) => !p.rows[n - 1])
  if (bad.length) throw new Error(`목록에 없는 번호예요: ${bad.join(', ')}`)
  for (const [i, row] of p.rows.entries()) if (!except.includes(i + 1)) await calendar.add(row)
  return { version: 1, seen: p.seen, touched: p.touched }
}

/** 단계 하나를 감싼다. 매분 되풀이되므로 같은 오류는 하루 한 번만 알린다. */
export async function guarded(file: string, step: () => Promise<void>, report: (text: string) => void, now: Date): Promise<void> {
  try { await step() } catch (e) {
    const text = e instanceof Error ? e.message : String(e)
    const record = JSON.stringify({ date: todayIso(now), text })
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === record) return
    writeWhole(file, record)
    report(text)
  }
}
