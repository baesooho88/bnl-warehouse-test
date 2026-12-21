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
import { listFolders, readFolders, readStable } from './folders'
import { fileDate, FOLDERS } from './rules'
import { runOnce } from './run'
import { connect, openClient } from './session'
import { writeWhole } from './state'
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

async function run() {
  try {
    dropOldLogs()
    const folders = readFolders(DIR)
    await runOnce({ dir: DIR, now: () => new Date(), list: () => listFolders(folders, new Date()), read: readStable, connect: () => connect(openClient(DIR, crypto)), notify: toast, log })
  } catch (e) {
    // 매분 되풀이되므로 같은 오류는 하루 한 번만 남기고 알린다
    const text = e instanceof Error ? e.message : String(e)
    const file = path.join(DIR, 'last-error.json')
    const now = JSON.stringify({ date: todayIso(new Date()), text })
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === now) return
    log(`멈춤: ${text}`)
    writeWhole(file, now)
    toast(`자동 업로드가 멈췄어요: ${text}`)
  }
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

const command = { run, login, check }[process.argv[2] ?? '']
if (!command) {
  console.error('사용법: agent.mjs run | login | check')
  process.exit(1)
}
command().then(() => process.exit(), (e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
