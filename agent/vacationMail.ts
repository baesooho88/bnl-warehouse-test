import { addDays, daysBetween, formatDay, isWeekend } from '../src/lib/dates'
import type { VacationType } from '../src/vacation/calendar'
import type { Mail } from './outlook'

export type Entry = { name: string; date: string } & (
  | { op: 'apply' | 'cancel'; type: VacationType }
  | { op: 'change'; from: VacationType; to: VacationType })
type What = { op: 'apply' | 'cancel'; type: VacationType } | { op: 'change'; from: VacationType; to: VacationType }

// 이 아래는 이전 메일이거나 서명이다
const QUOTE = /^\s*(?:(?:from|sent|보낸\s*사람|보낸\s*날짜|발신)\s*:|-{3,}\s*original|[-_=]{10,})/i
const CONTACT = /^\W*(?:mobile|phone|tel|fax|e-?mail|address|add|주소|전화|휴대폰|핸드폰|팩스|연락처)(?![가-힣])/i
const PHONE = /\d{2,4}[-.) ]+\d{3,4}[-. ]+\d{4}/g
// 신청 줄을 뒤집을 수 있는 말. 읽어 낸 취소·변경 줄이 없는데 이 말이 있으면 넣지 않는다.
const UNDO = /취소|변경|철회|정정|연기|보류/

const RANK = '(?:사원|주임|대리|과장|차장|부장|팀장|실장|이사|님)'
// 이름 자리에는 항목 이름도 온다. 성씨로 시작하고 아는 항목 이름이 아닌 것만 사람으로 본다.
const SURNAME = '강고공곽구국권금기길김나남노도동류마맹명모문민박반방배백변봉부서석선설성소손송신심안양어엄여연염예오옥왕용우원위유육윤은이인임장전정제조주지진차채천최추탁태편표하한함허현형홍황'
const NOT_NAME = /^(?:성명|이름|구분|기간|기타|소속|신청|신청인|신청서|신청일|신청자|연차|연락처|오전|오후|오전반차|오후반차|안내|전화|전달|제목|제출|주소|인원|이유|송부|하계|동계|반차|경조|공지|공유|수정|주말|부재|부재중|인사|지원|현황|장소|명단|일정)$/
const isName = (s: string) => SURNAME.includes(s[0]) && !NOT_NAME.test(s)
const NAMED = new RegExp(`^[^가-힣\\w]*(?:(?:신청자|신청인|성명|이름)\\s*:\\s*)?([가-힣]{2,4})\\s*${RANK}?\\s*:\\s*`)
const APPLICANT = /^[^가-힣\w]*(?:신청자|신청인|성명|이름)\s*:\s*/

const DAY = String.raw`(?:\s*\(\s*([월화수목금토일])(?:요일)?\s*\))?`
const FULL = String.raw`(?<!\d)(?:(\d{4})-(\d{1,2})-(\d{1,2})|(?:(\d{4}|\d{2})\s*[.년/]\s*)?(\d{1,2})\s*[./월]\s*(\d{1,2}))(?!\d)\s*일?\.?${DAY}`
const LOOSE = /(?<!\d)(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\s*[./월]\s*\d{1,2})(?!\d)/
const HALF_DAYS = /(?<![\d.])(\d\.\d)\s*일/g

const koreanDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10)
const valid = (iso: string) => addDays(iso, 0) === iso
const isoOf = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** 줄에서 첫 날짜 묶음(여러 날·기간 포함)을 떼어 낸다. 분명하지 않으면 null. */
function takeDates(line: string, received: string): { dates: string[]; rest: string } | null {
  let last = ''
  const read = (m: RegExpExecArray): string | null => {
    const [y, mo, d] = m[1] ? [m[1], +m[2], +m[3]] : [m[4], +m[5], +m[6]]
    const near = last || received
    const year = y ? (y.length === 2 ? 2000 + +y : +y) : null
    const iso = (year ? [year] : [-1, 0, 1].map((n) => +near.slice(0, 4) + n)).map((v) => isoOf(v, mo, d)).filter(valid)
      .sort((p, q) => Math.abs(Date.parse(p) - Date.parse(near)) - Math.abs(Date.parse(q) - Date.parse(near)))[0]
    return iso && (!m[7] || formatDay(iso).at(-2) === m[7]) ? iso : null
  }
  const first = new RegExp(FULL).exec(line)
  if (!first) return null
  let at = first.index + first[0].length
  const start = read(first)
  if (!start) return null
  last = start
  const spans = [[start, start]]
  for (;;) {
    const sep = /^\s*(?:([~∼〜])|([-–—])|[,、·&]|및)\s*/.exec(line.slice(at))
    if (!sep) break
    const tail = line.slice(at + sep[0].length)
    let next: string | null
    let length: number
    const full = new RegExp(`^${FULL}`).exec(tail)
    if (full) {
      next = read(full)
      if (!next) return null
      length = full[0].length
    } else {
      // '일'이 붙은 숫자는 일수일 수 있어 물결표 뒤에서만 날짜로 본다
      const day = new RegExp(`^(\\d{1,2})(?!\\d|\\.\\d|\\s*[./월]\\s*\\d)${sep[1] ? '\\s*일?' : '(?!\\s*일)'}${DAY}`).exec(tail)
      if (!day || +day[1] <= +last.slice(8)) break
      next = `${last.slice(0, 8)}${day[1].padStart(2, '0')}`
      if (!valid(next) || (day[2] && formatDay(next).at(-2) !== day[2])) return null
      length = day[0].length
    }
    if (sep[1] || sep[2]) spans.at(-1)![1] = next
    else spans.push([next, next])
    last = next
    at += sep[0].length + length
  }
  const dates: string[] = []
  for (const [from, to] of spans) {
    if (from > to || from < addDays(received, -60) || to > addDays(received, 365)) return null
    const days = daysBetween(from, to).filter((d) => !isWeekend(d))
    if (!days.length) return null
    dates.push(...days)
  }
  if (new Set(dates).size !== dates.length) return null
  return { dates, rest: `${line.slice(0, first.index)} ${line.slice(at)}` }
}

const TYPE = String.raw`오전\s*반차|오후\s*반차|[연년]차|건강\s*검진|검진|경조\s*휴가`
function typeOf(word: string): VacationType {
  const w = word.replace(/\s/g, '')
  return w === '오전반차' || w === '오후반차' ? w : /차$/.test(w) ? '연차' : '기타'
}

/** 날짜와 이름을 뗀 나머지. 아는 말로 모두 설명될 때만 값을 준다. explicit: 종류나 일수가 적혀 있음 */
function readWhat(text: string, days: number, halfSubject: boolean): { what: What; explicit: boolean } | null {
  let rest = text
  const take = (re: RegExp) => {
    const found = [...rest.matchAll(re)]
    rest = rest.replace(re, ' ')
    return found
  }
  const lengths = [...take(HALF_DAYS), ...take(/(?<![\d.])(\d{1,2})\s*일간?/g)].map((m) => +m[1])
  const change = take(new RegExp(`(${TYPE})\\s*(?:->|=>|→|>)\\s*(${TYPE})\\s*(?:으?로\\s*)?변경`, 'g'))
  const cancel = take(/취소/g)
  const types = take(new RegExp(TYPE, 'g')).map((m) => typeOf(m[0]))
  const halves = take(/반차/g)
  const marks = take(/오전|오후/g).map((m) => m[0])
  take(/휴가|신청|일시|기간|날짜|일자/g)
  if (rest.replace(/[\s()[\]/,.:*•·▶■※–—-]/g, '')) return null
  if (lengths.length > 1 || types.length > 1 || marks.length > 1 || halves.length > 1 || cancel.length > 1) return null
  const length = lengths[0] as number | undefined

  if (change.length) {
    if (change.length > 1 || cancel.length || types.length || marks.length || halves.length || length !== undefined) return null
    const [from, to] = [typeOf(change[0][1]), typeOf(change[0][2])]
    return from === to ? null : { what: { op: 'change', from, to }, explicit: true }
  }
  let type: VacationType | undefined = types[0]
  if (!type && (halves.length || length === days * 0.5)) {
    if (!marks.length) return null
    type = marks[0] === '오전' ? '오전반차' : '오후반차'
  } else if (marks.length || halves.length) return null
  const explicit = !!type || length !== undefined
  if (!explicit && (halfSubject || cancel.length)) return null
  type ??= '연차'
  if (length !== undefined && length !== days * (type.endsWith('반차') ? 0.5 : 1)) return null
  return { what: { op: cancel.length ? 'cancel' : 'apply', type }, explicit }
}

/** 제목 괄호 안의 이름. 하나로 정해지지 않으면 '' */
function subjectName(subject: string): string {
  const at = subject.indexOf('(')
  if (at < 0 || /외\s*\d+\s*(?:명|인)/.test(subject)) return ''
  const words = subject.slice(at).replace(new RegExp(RANK, 'g'), ' ').match(/[가-힣]+/g) ?? []
  const names = [...new Set(words.filter((w) => w.length >= 2 && w.length <= 4 && isName(w)))]
  return names.length === 1 ? names[0] : ''
}

/** 메일 하나를 달력에 넣을 줄과 사람이 볼 줄로 나눈다. 추측이 필요하면 모두 unclear로 보낸다. */
export function parseVacationMail(mail: Pick<Mail, 'subject' | 'body' | 'received'>): { entries: Entry[]; unclear: string[] } {
  const received = koreanDay(mail.received)
  const subject = mail.subject.normalize('NFKC')
  const all = mail.body.normalize('NFKC').split(/\r\n|\r|\n/).map((l) => l.trim())
  const end = all.findIndex((l) => QUOTE.test(l))
  const lines = (end < 0 ? all : all.slice(0, end)).filter((l) => l && !CONTACT.test(l)).map((l) => l.replace(PHONE, ' ').trim())

  const unclear: string[] = []
  const clear: { line: string; entries: Entry[]; explicit: boolean }[] = []
  let undo = UNDO.test(subject)
  let person = subjectName(subject)
  for (const line of lines) {
    const named = NAMED.exec(line)
    const name = named && isName(named[1]) ? named[1] : null
    if (!LOOSE.test(line.replace(HALF_DAYS, ' '))) {
      undo ||= UNDO.test(line)
      const applicant = APPLICANT.exec(line)
      if (applicant) {
        const who = line.slice(applicant[0].length).replace(new RegExp(`\\s*${RANK}\\s*$`), '').trim()
        person = /^[가-힣]{2,4}$/.test(who) && isName(who) ? who : ''
      } else if (name && !line.slice(named![0].length)) person = name
      continue
    }
    const text = name ? line.slice(named![0].length) : line
    // 콜론 앞을 이름으로 읽지 못했으면 누구 것인지 모른다: 아래 줄도 앞사람 것으로 보지 않는다
    if (name) person = name
    else if (/^[^\d:]*[가-힣][^\d:]*:/.test(line) && !/^\W*(?:휴가\s*)?(?:일시|기간|날짜|일자)\s*:/.test(line)) person = ''
    const halves = text.match(HALF_DAYS)?.join(' ') ?? ''
    const found = person ? takeDates(text.replace(HALF_DAYS, ' '), received) : null
    const read = found && !LOOSE.test(found.rest) ? readWhat(`${found.rest} ${halves}`, found.dates.length, subject.includes('반차')) : null
    if (found && read) clear.push({ line, explicit: read.explicit || found.dates.length > 1, entries: found.dates.map((date) => ({ name: person, date, ...read.what })) })
    else unclear.push(line)
  }

  // 종류나 일수가 적힌 줄이 있으면, 날짜 하나만 있는 줄은 문서 날짜일 수 있다
  const explicit = clear.some((c) => c.explicit)
  const kept = clear.filter((c) => c.explicit || !explicit || !unclear.push(c.line))

  // 같은 사람의 같은 날은 하나로. 신청 뒤의 취소·변경은 취소·변경을 따른다.
  const byDay = new Map<string, { entry: Entry | null; lines: string[] }>()
  for (const { line, entries } of kept) for (const e of entries) {
    const key = `${e.date}|${e.name}`
    const had = byDay.get(key)
    if (!had) { byDay.set(key, { entry: e, lines: [line] }); continue }
    had.lines.push(line)
    if (had.entry) had.entry = merge(had.entry, e) ?? merge(e, had.entry)
  }
  const entries: Entry[] = []
  for (const { entry, lines: from } of byDay.values()) {
    if (entry) entries.push(entry)
    else unclear.push(...from)
  }

  // 이미 읽은 날짜를 다시 말하는 안내 문장은 넘어간다. 앞에 다른 사람이 있거나 종류를 말하면 남긴다.
  const known = new Set(entries.map((e) => e.date))
  const left = [...new Set(unclear)].filter((line) => {
    if (UNDO.test(line)) return true
    const found = takeDates(line, received)
    return !found || LOOSE.test(found.rest) || /^[^\d]*[가-힣]/.test(line) || /반차|오전|오후|검진|경조|\d\s*일/.test(found.rest)
      || !/[가-힣]/.test(found.rest) || !found.dates.every((d) => known.has(d))
  })
  undo ||= left.some((l) => UNDO.test(l))
  if (undo && entries.length && entries.every((e) => e.op === 'apply')) return { entries: [], unclear: [...new Set([...kept.map((c) => c.line), ...left])] }
  return { entries, unclear: entries.length || left.length ? left : ['휴가 내용을 찾지 못했어요'] }
}

function merge(old: Entry, e: Entry): Entry | null {
  if (JSON.stringify(old) === JSON.stringify(e)) return old
  if (old.op !== 'apply') return null
  return (e.op === 'cancel' && e.type === old.type) || (e.op === 'change' && e.from === old.type) ? e : null
}
