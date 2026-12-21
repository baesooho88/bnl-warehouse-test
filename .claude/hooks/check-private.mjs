// Claude가 git commit을 실행하기 직전에, 공개 저장소에 올라가면 안 되는 것이 있으면 막는다(종료 코드 2 = 차단).
// add와 commit을 한 명령으로 실행하는 일이 많아, 스테이지만이 아니라 바뀐 파일 전체를 본다.
// 찾은 값은 출력하지 않고 위치만 알린다.
// shortcut: 사람 이름은 형식이 없어 찾지 못한다, 원본 값을 옮겨 적었으면 `npm run fixtures`의 잔존 검사를 쓴다.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const FAKE_PHONE = /^01\d(00000000|12345678)$/
const FAKE_EMAIL = /@([\w-]+\.)*(example\.\w+|email\.com|internal|test|invalid|localhost)$|^noreply@/i

const isServiceKey = (jwt) => {
  try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).role === 'service_role' } catch { return false }
}

function problems(text) {
  const found = []
  if ((text.match(/(?<!\d)01[016789][-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g) ?? []).some((p) => !FAKE_PHONE.test(p.replace(/\D/g, '')))) found.push('전화번호')
  if ((text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}\b/gi) ?? []).some((m) => !FAKE_EMAIL.test(m))) found.push('이메일')
  if (/sb_secret_\w{10}|sbp_[0-9a-f]{20}|gh[pousr]_\w{20}|github_pat_\w{20}|-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)
    || /(VAPID_PRIVATE_KEY|SERVICE_ROLE_KEY)["']?\s*[:=]\s*["']?[\w-]{30}/.test(text)
    || (text.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? []).some(isServiceKey)) found.push('비밀 키')
  return found
}

const badFile = (f) => {
  const base = path.basename(f)
  return f.startsWith('source/')
    || (/\.(xls[xmb]?|csv)$/i.test(f) && !f.startsWith('tests/fixtures/'))
    || (base.startsWith('.env') && base !== '.env.example')
    || base.endsWith('.local')
    || base === 'folders.json' || base === 'vacation.json'
}

function check(command, cwd) {
  const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  cwd = git('rev-parse', '--show-toplevel').trim()
  const out = []
  if (/\bgit\b[^|;&\n]*\badd\b[^|;&\n]*\s(-\w*f\w*|--force)\b/.test(command)) out.push('git add --force: 제외된 파일이 들어갈 수 있음')
  for (const p of problems(command)) out.push(`커밋 메시지·명령: ${p}`)

  const list = (...args) => git(...args, '-z').split('\0').filter(Boolean)
  const untracked = list('ls-files', '--others', '--exclude-standard').filter((f) => f !== 'package-lock.json')
  const changed = new Set(['HEAD', '--cached'].flatMap((x) => list('diff', x, '--name-only', '--diff-filter=d')))
  for (const f of new Set([...changed, ...untracked])) if (badFile(f)) out.push(`${f}: 올리면 안 되는 파일`)

  const scan = (f, line, text) => { for (const p of problems(text)) out.push(`${f}:${line}: ${p}`) }
  for (const f of untracked) {
    const full = path.join(cwd, f)
    if (!fs.statSync(full, { throwIfNoEntry: false })?.isFile()) continue
    const body = fs.readFileSync(full)
    if (!body.includes(0)) body.toString('utf8').split('\n').forEach((t, i) => scan(f, i + 1, t))
  }
  // 이미 스테이지한 내용과 작업 폴더의 내용이 다를 수 있어 둘 다 본다. 새로 넣는 줄만 본다.
  for (const x of ['HEAD', '--cached']) {
    let file = '', line = 0
    for (const t of git('diff', x, '-U0', '--no-color', '--no-ext-diff', '--', '.', ':!package-lock.json').split('\n')) {
      if (t.startsWith('+++ ')) file = t.slice(4).replace(/^b\//, '').trim()
      else if (t.startsWith('@@')) line = Number(/\+(\d+)/.exec(t)[1])
      else if (t.startsWith('+')) scan(file, line++, t.slice(1))
    }
  }
  return [...new Set(out)]
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'))
  const command = input.tool_input?.command ?? ''
  if (/\bgit\b[^|;&\n]*\bcommit\b/.test(command)) {
    const out = check(command, input.cwd)
    if (out.length) {
      console.error(`공개 저장소에 올리면 안 되는 내용이 있어 커밋을 막았습니다.\n${out.slice(0, 20).map((x) => `- ${x}`).join('\n')}\n값을 테스트용 가짜 값으로 바꾸거나 파일을 빼세요. 검사를 피해 커밋하지 말고, 잘못 찾은 것이면 사용자에게 알리세요.`)
      process.exit(2)
    }
  }
} catch (e) {
  console.error(`개인정보 검사를 실행하지 못해 커밋을 막았습니다: ${e.message}`)
  process.exit(2)
}
