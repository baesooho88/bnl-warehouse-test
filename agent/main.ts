import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline/promises'
import { Writable } from 'node:stream'
import { adminEmail, roleOf } from '../src/auth/auth'
import { addDays, todayIso } from '../src/lib/dates'
import { uploadFiles } from '../src/lib/upload'
import type { Outbound } from '../src/domain/types'
import type { UploadRepository } from '../src/storage/repository'
import { addVacation, changeTypeIf, deleteVacationIf, fetchDates, recentNames } from '../src/vacation/vacations'
import { listFolders, readFolders, readStable } from './folders'
import { readMails } from './outlook'
import { fileDate, FOLDERS } from './rules'
import { runOnce } from './run'
import { connect, openClient } from './session'
import { writeWhole } from './state'
import { parseVacationMail } from './vacationMail'
import { loadVacationState, runVacations, saveVacationState, type Calendar } from './vacationRun'
import { guarded, preview, start, type Preview } from './vacationStart'
import { protect, toast, unprotect } from './windows'

// %LOCALAPPDATA%가 아니라 사용자 폴더: 앱마다 따로 보이는 일이 없다
const DIR = path.join(os.homedir(), '.bnl-warehouse-agent')
const LOGS = path.join(DIR, 'logs')
const crypto = { protect, unprotect }

function log(text: string) {
  const now = new Date()
  fs.mkdirSync(LOGS, { recursive: true })
  fs.appendFileSync(path.join(LOGS, `${todayIso(now)}.log`), `${now.toTimeString().slice(0, 8)} ${text}\n`)
}

function dropOldLogs() {
  if (!fs.existsSync(LOGS)) return
  const keep = `${addDays(todayIso(new Date()), -30)}.log`
  for (const f of fs.readdirSync(LOGS)) if (/^\d{4}-\d\d-\d\d\.log$/.test(f) && f < keep) fs.rmSync(path.join(LOGS, f))
}

const VACATION = path.join(DIR, 'vacation.json')
const PREVIEW = path.join(DIR, 'vacation-preview.json')

async function openCalendar(): Promise<Calendar | 'login'> {
  const c = await connect(openClient(DIR, crypto))
  if (c === 'login') return c
  return {
    people: () => recentNames(c.db),
    fetch: (dates) => fetchDates(c.db, dates),
    add: (v) => addVacation(c.db, v),
    remove: (v) => deleteVacationIf(c.db, v),
    change: (v, to) => changeTypeIf(c.db, v, to),
  }
}

/** 아웃룩 계정과 폴더 이름. 이 파일이 없으면 휴가 기능은 꺼진 것이다. */
function mailbox(): { account: string; folder: string } {
  const box = JSON.parse(fs.readFileSync(VACATION, 'utf8'))
  if (!box.account || !box.folder) throw new Error('vacation.json에 account와 folder를 적어 주세요')
  return box
}

async function run() {
  const report = (what: string) => (text: string) => { log(`${what} 멈춤: ${text}`); toast(`${what}가 멈췄어요: ${text}`) }
  await guarded(path.join(DIR, 'last-error.json'), async () => {
    dropOldLogs()
    const folders = readFolders(DIR)
    await runOnce({ dir: DIR, now: () => new Date(), list: () => listFolders(folders, new Date()), read: readStable, connect: () => connect(openClient(DIR, crypto)), notify: toast, log })
  }, report('자동 업로드'), new Date())
  await guarded(path.join(DIR, 'last-error-vacation.json'), async () => {
    if (!fs.existsSync(VACATION)) return
    await runVacations({ dir: DIR, now: () => new Date(), read: (skip) => readMails(mailbox(), 60, skip), connect: openCalendar, notify: toast, log })
  }, report('휴가 등록'), new Date())
}

/** 폴더의 메일을 모두 해석해 보여 주고, 넣을 휴가 목록을 파일로 남긴다. 달력은 읽기만 한다. */
async function vacationCheck() {
  const box = readMails(mailbox(), null, [], 90_000)
  if (box.status !== 'ok') throw new Error(box.status === 'off' ? '아웃룩이 꺼져 있어요' : '아웃룩에서 휴가 폴더를 찾지 못했어요')
  const calendar = await openCalendar()
  if (calendar === 'login') throw new Error('먼저 로그인해 주세요 (npm run agent:login)')
  const now = new Date()
  const people = new Set(await calendar.people())
  const dates = [...new Set(box.mails.flatMap((m) => parseVacationMail(m, people).entries.map((e) => e.date)))].filter((d) => d >= todayIso(now))
  const r = preview(box.mails, dates.length ? await calendar.fetch(dates) : [], now, people)
  console.log(`메일 ${box.mails.length}통: 자동 처리 ${r.clear}통, 확인 필요 ${r.unclear.length}통`)
  for (const u of r.unclear) console.log(`- ${u.subject}\n    ${u.lines.join('\n    ')}`)
  if (r.differs.length) console.log(`\n달력과 다른 휴가(바꾸지 않아요)\n${r.differs.join('\n')}`)
  console.log(`\n달력에 넣을 휴가 ${r.preview.rows.length}건`)
  r.preview.rows.forEach((v, i) => console.log(`${i + 1}. ${v.date} ${v.name} ${v.type}`))
  writeWhole(PREVIEW, JSON.stringify(r.preview))
  console.log('확인만 했고 아무것도 넣지 않았어요.')
}

async function vacationStart() {
  const [flag, ...rest] = process.argv.slice(3)
  if (flag && (flag !== '--except' || !rest.length)) throw new Error('사용법: npm run agent:vacation-start -- --except 2,5')
  const except = rest.join(',').split(/[,\s]+/).filter(Boolean).map(Number) // PowerShell은 2,5를 둘로 나눠 넘긴다
  if (loadVacationState(DIR)) throw new Error('휴가 등록이 이미 켜져 있어요')
  if (!fs.existsSync(PREVIEW)) throw new Error('먼저 확인해 주세요 (npm run agent:vacation-check)')
  const calendar = await openCalendar()
  if (calendar === 'login') throw new Error('먼저 로그인해 주세요 (npm run agent:login)')
  let added = 0
  const add: Calendar['add'] = async (v) => {
    const result = await calendar.add(v)
    if (result === 'ok') { added++; log(`휴가 추가 ${v.date} ${v.name} ${v.type}`) }
    return result
  }
  saveVacationState(DIR, await start(JSON.parse(fs.readFileSync(PREVIEW, 'utf8')) as Preview, except, { add }, new Date()))
  fs.rmSync(PREVIEW)
  console.log(`${added}건을 넣고 휴가 메일 자동 등록을 켰어요.`)
}

async function login() {
  const ask = async (label: string, hidden: boolean) => {
    // 보이는 입력은 readline이 줄을 다시 그리므로 안내도 readline에 맡긴다(직접 쓰면 지워진다)
    if (hidden) process.stdout.write(label)
    const output = hidden ? new Writable({ write: (_c, _e, done) => done() }) : process.stdout
    const rl = readline.createInterface({ input: process.stdin, output, terminal: true })
    const answer = await rl.question(hidden ? '' : label)
    rl.close()
    if (hidden) process.stdout.write('\n')
    return answer
  }
  fs.mkdirSync(DIR, { recursive: true })
  const client = openClient(DIR, crypto)
  const email = adminEmail(await ask('관리자 아이디: ', false))
  const { data, error } = await client.auth.signInWithPassword({ email, password: await ask('비밀번호(화면에 보이지 않아요): ', true) })
  if (error) throw new Error(`로그인하지 못했어요 (${error.message})`)
  if (roleOf(data.session) !== 'admin') {
    await client.auth.signOut({ scope: 'local' })
    throw new Error('관리자 계정이 아니에요')
  }
  console.log('로그인됐어요. 비밀번호는 저장하지 않았어요.')
}

/** 올리지 않고 폴더마다 최신 파일을 해석해 본다 */
async function check() {
  const now = new Date()
  const listing = await listFolders(readFolders(DIR), now)
  let outbound: Outbound[] = []
  const repo: UploadRepository = {
    getRange: async (from, to) => ({ inbound: [], outbound: outbound.filter((o) => o.baseDate >= from && o.baseDate <= to) }),
    replaceDays: async (kind, _dates, _in, out) => { if (kind === '출고') outbound = out },
  }
  let bad = false
  for (const key of FOLDERS) {
    const files = listing[key]
    if (!files) { bad = true; console.log(`${key}: ❌ 폴더에 접근하지 못함`); continue }
    const latest = files.map((f) => ({ f, date: fileDate(key, f.name, new Date(f.mtime))! })).sort((a, b) => a.date.localeCompare(b.date) || a.f.mtime - b.f.mtime).at(-1)
    if (!latest) { bad = true; console.log(`${key}: ❌ 받는 이름의 파일이 없음`); continue }
    const data = await readStable(latest.f)
    if (!data) { bad = true; console.log(`${key}: ${latest.f.name} 저장 중`); continue }
    const lines = await uploadFiles([{ name: latest.f.name, data }], { online: true, repo, now: new Date(latest.f.mtime), setFileName: () => {}, saveRi: async () => {}, saveStock: async () => {} })
    bad ||= lines.some((l) => l.level === 'error')
    const warnings = lines.filter((l) => l.level === 'warn').length
    console.log(`${key} (${files.length}개 중 최신): ${lines.filter((l) => l.level !== 'warn').map((l) => l.text).join(' / ')}${warnings ? ` · 경고 ${warnings}개` : ''}`)
  }
  console.log('확인만 했고 아무것도 올리지 않았어요.')
  if (bad) process.exitCode = 1
}

const command = { run, login, check, 'vacation-check': vacationCheck, 'vacation-start': vacationStart }[process.argv[2] ?? '']
if (!command) {
  console.error('사용법: agent.mjs run | login | check | vacation-check | vacation-start')
  process.exit(1)
}
command().then(() => process.exit(), (e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
