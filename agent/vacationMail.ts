import { addDays, daysBetween, formatDay, isWeekend } from '../src/lib/dates'
import type { VacationType } from '../src/vacation/calendar'
import type { Mail } from './outlook'

export type Entry = { name: string; date: string } & (
  | { op: 'apply' | 'cancel'; type: VacationType }
  | { op: 'change'; from: VacationType; to: VacationType })
type What = { op: 'apply' | 'cancel'; type: VacationType } | { op: 'change'; from: VacationType; to: VacationType }

// 이 아래는 이전 메일이다
const QUOTE = /^\s*(?:(?:from|sent|보낸\s*사람|보낸\s*날짜|발신)\s*:|-{3,}\s*original)/i
const CONTACT = /^\W*(?:mobile|phone|tel|fax|e-?mail|address|add|주소|전화|휴대폰|핸드폰|팩스|연락처)(?![가-힣])/i
const PHONE = /(?<![\d./-])(?:0|82[-. ]+0?)\d{1,2}[-.) ]+\d{3,4}[-. ]+\d{4}/g
// 신청 줄을 뒤집을 수 있는 말
const UNDO = /취소|변경|철회|정정|연기|보류|무효|반려|삭제|제외|미사용|사용\s*(?:하지\s*)?않|출근/

const RANK = '(?:사원|주임|대리|과장|차장|부장|팀장|실장|이사)'
const NAMED = new RegExp(`^[^가-힣\\w]*(?:(?:신청자|신청인|성명|이름)\\s*:\\s*)?([가-힣]{2,4})\\s*${RANK}?님?\\s*:\\s*`)
const APPLICANT = /^[^가-힣\w]*(?:신청자|신청인|성명|이름)\s*:\s*/
/** 이름만 있는 줄. '○○○ 과장님'은 인사말이라 뺀다. */
const ALONE = new RegExp(`^(?:(?:신청자|신청인|성명|이름)\\s*)?([가-힣]{2,4}?)\\s*${RANK}?$`)
const DATE_LABEL = /^\W*(?:(?:휴가|연차|반차|사용)?\s*(?:일시|기간|날짜|일자)|신청\s*기간)\s*:/

const DAY = String.raw`(?:\s*\(\s*([월화수목금토일])(?:요일)?\s*\))?`
const FULL = String.raw`(?<!\d)(?:(\d{4})-(\d{1,2})-(\d{1,2})|(?:(\d{4}(?=\s*[.년/])|\d{2}(?=\s*[.년]))\s*[.년/]\s*)?(\d{1,2})\s*[./월]\s*(\d{1,2}))(?!\d)\s*일?\.?${DAY}`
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

/** 날짜와 이름을 뗀 나머지. 아는 말로 모두 설명될 때만 값을 준다. typed: 종류가 적혀 있음, explicit: 종류나 일수가 적혀 있음 */
function readWhat(text: string, days: number, halfSubject: boolean): { what: What; explicit: boolean; typed: boolean } | null {
  if (/(?:신청|제출|작성|기안)\s*일/.test(text)) return null // 휴가 날짜가 아니다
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
  take(/휴가|신청|사용|일시|기간|날짜|일자/g)
  if (rest.replace(/[\s()[\]/,.:*•·▶■※–—-]/g, '')) return null
  if (lengths.length > 1 || types.length > 1 || marks.length > 1 || halves.length > 1 || cancel.length > 1) return null
  const length = lengths[0] as number | undefined

  if (change.length) {
    if (change.length > 1 || cancel.length || types.length || marks.length || halves.length || length !== undefined) return null
    const [from, to] = [typeOf(change[0][1]), typeOf(change[0][2])]
    return from === to ? null : { what: { op: 'change', from, to }, explicit: true, typed: true }
  }
  let type: VacationType | undefined = types[0]
  if (!type && (halves.length || length === days * 0.5)) {
    if (!marks.length) return null
    type = marks[0] === '오전' ? '오전반차' : '오후반차'
  } else if (marks.length || halves.length) return null
  const typed = !!type
  const explicit = typed || length !== undefined
  if (!explicit && (halfSubject || cancel.length)) return null
  type ??= '연차'
  if (length !== undefined && length !== days * (type.endsWith('반차') ? 0.5 : 1)) return null
  return { what: { op: cancel.length ? 'cancel' : 'apply', type }, explicit, typed }
}

const SUBJECT_WORDS = /^(?:휴가|신청|신청서|휴가신청서|연차|년차|반차|오전|오후|오전반차|오후반차|건강|건강검진|검진|경조|경조휴가|송부|재송부|수정|누락|월요일|화요일|수요일|목요일|금요일)$/

/** 제목 괄호 안의 이름. 아는 사람 하나로 정해지지 않으면 '' */
function subjectName(subject: string, people: Set<string>): string {
  const inner = /\(.*\)/.exec(subject)?.[0] ?? ''
  if (/외\s*\d/.test(subject) || /(?<![가-힣])[외등](?![가-힣])/.test(inner)) return ''
  const words = inner.replace(new RegExp(`${RANK}님?`, 'g'), ' ').match(/[가-힣]{2,}/g) ?? []
  const names = [...new Set(words.filter((w) => !SUBJECT_WORDS.test(w)))]
  return names.length === 1 && people.has(names[0]) ? names[0] : ''
}

const typesIn = (e: Entry) => (e.op === 'change' ? [e.from, e.to] : [e.type])
/** 다른 곳에 적힌 종류 가운데 연차가 아닌 것 */
const otherTypes = (text: string) => text.match(/오전\s*반차|오후\s*반차|반차|오전|오후|검진|경조|병가|공가|예비군|민방위|출산|육아|휴직|조퇴|외출|출장|재택/g) ?? []
/** 그 종류가 읽어 낸 휴가에 모두 있는가 */
const typesAgree = (text: string, entries: Entry[]) => otherTypes(text).every((w) => entries.some((e) => typesIn(e).some((t) =>
  /검진|경조/.test(w) ? t === '기타' : w === '반차' ? t.endsWith('반차') : t === `${w.slice(0, 2)}반차`)))

/**
 * 메일 하나를 달력에 넣을 줄과 사람이 볼 줄로 나눈다. 추측이 필요하면 모두 unclear로 보낸다.
 * people: 달력에 이미 있는 이름. 항목 이름이나 지명을 사람으로 읽지 않도록 이 안의 이름만 사람으로 본다.
 */
export function parseVacationMail(mail: Pick<Mail, 'subject' | 'body' | 'received'>, people: Set<string>): { entries: Entry[]; unclear: string[] } {
  const received = koreanDay(mail.received)
  const subject = mail.subject.normalize('NFKC')
  const all = mail.body.normalize('NFKC').split(/\r\n|\r|\n/).map((l) => l.trim())
  const end = all.findIndex((l) => QUOTE.test(l))
  const lines = (end < 0 ? all : all.slice(0, end)).filter((l) => l && !CONTACT.test(l))

  const unread: { line: string; who: string }[] = []
  const clear: { line: string; entries: Entry[]; explicit: boolean; typed: boolean }[] = []
  const notes: string[] = [] // 날짜 없는 줄
  let person = subjectName(subject, people)
  for (const raw of lines) {
    const line = raw.replace(PHONE, ' ').trim()
    const named = NAMED.exec(line)
    const name = named && people.has(named[1]) ? named[1] : null
    const text = name ? line.slice(named![0].length) : line
    if (!LOOSE.test(line.replace(HALF_DAYS, ' '))) {
      const applicant = APPLICANT.exec(line)
      const alone = ALONE.exec(line.replace(/\([^)]*\)/g, '').trim())
      if (applicant) {
        const who = line.slice(applicant[0].length).replace(new RegExp(`\\s*${RANK}?님?\\s*$`), '')
        person = people.has(who) ? who : ''
      } else if (alone && !line.endsWith('님')) person = people.has(alone[1]) ? alone[1] : ''
      else if (name) {
        person = name
        if (text) unread.push({ line: raw, who: name })
      } else notes.push(raw)
      continue
    }
    // 콜론 앞을 이름으로 읽지 못했으면 누구 것인지 모른다: 아래 줄도 앞사람 것으로 보지 않는다
    if (name) person = name
    else if (/^[^\d:]*[가-힣][^\d:]*:/.test(line) && !DATE_LABEL.test(line)) person = ''
    const halves = text.match(HALF_DAYS)?.join(' ') ?? ''
    const found = person ? takeDates(text.replace(HALF_DAYS, ' '), received) : null
    const read = found && !LOOSE.test(found.rest) ? readWhat(`${found.rest} ${halves}`, found.dates.length, subject.includes('반차')) : null
    if (found && read) clear.push({ line: raw, typed: read.typed, explicit: read.explicit || found.dates.length > 1, entries: found.dates.map((date) => ({ name: person, date, ...read.what })) })
    else unread.push({ line: raw, who: person })
  }

  // 날짜 하나만 있는 줄은 문서 날짜일 수 있어, 그 줄뿐일 때만 휴가로 본다
  const kept = clear.filter((c) => c.explicit || clear.length === 1 || !unread.push({ line: c.line, who: c.entries[0].name }))

  // 같은 사람의 같은 날은 하나로. 신청 뒤의 취소·변경은 취소·변경을 따른다.
  const byDay = new Map<string, { entry: Entry | null; lines: string[] }>()
  for (const { line, entries } of kept) for (const e of entries) {
    const key = `${e.date}|${e.name}`
    const had = byDay.get(key)
    if (!had) { byDay.set(key, { entry: e, lines: [line] }); continue }
    had.lines.push(line)
    if (had.entry) had.entry = merge(had.entry, e) ?? merge(e, had.entry)
  }
  const doubtful: string[] = []
  let sure: { entry: Entry; lines: string[] }[] = []
  for (const { entry, lines: from } of byDay.values()) {
    if (entry) sure.push({ entry, lines: from })
    else doubtful.push(...from)
  }
  const drop = (test: (e: Entry) => boolean) => {
    for (const x of sure) if (test(x.entry)) doubtful.push(...x.lines)
    sure = sure.filter((x) => !test(x.entry))
  }

  // 이미 읽은 날짜를 다시 말하는 '추가하여 제출 드립니다' 같은 문장만 넘어간다
  const known = new Set(sure.map((x) => x.entry.date))
  const left = unread.filter(({ line }) => {
    const found = takeDates(line, received)
    return !found || !found.dates.every((d) => known.has(d)) || !/[가-힣]/.test(found.rest)
      || !!found.rest.replace(/추가하여|추가로|첨부와|같이|휴가|신청서|신청|제출|송부|드립니다|합니다|[을를\s.,]/g, '')
  })

  // 취소·변경을 말하는데 읽지 못했으면: 누구 것인지 알면 그 사람의 신청만, 모르면 모두 넣지 않는다
  for (const { line, who } of left) if (UNDO.test(line)) drop((e) => e.op === 'apply' && (!who || e.name === who))
  const undo = [subject, ...notes].filter((l) => UNDO.test(l))
  if (undo.length && (sure.every((x) => x.entry.op === 'apply') || undo.some((l) => /모두|전부|전체/.test(l)))) drop((e) => e.op === 'apply')

  // 종류나 일수가 제목이나 다른 줄에 따로 적혀 있고, 읽은 것과 맞지 않으면 넣지 않는다
  const entries = sure.map((x) => x.entry)
  const total = entries.reduce((n, e) => n + (typesIn(e).at(-1)!.endsWith('반차') ? 0.5 : 1), 0)
  const odd = notes.filter((l) => !typesAgree(l, entries) || (otherTypes(l).length > 0 && kept.some((c) => !c.typed))
    || [...l.matchAll(/(\d+(?:\.\d+)?)\s*일/g)].some((m) => +m[1] !== total))
  if (entries.length && (odd.length || !typesAgree(subject, entries))) {
    doubtful.push(...odd)
    drop(() => true)
  }

  const unclear = [...new Set([...doubtful, ...left.map((x) => x.line)])]
  return { entries: sure.map((x) => x.entry), unclear: sure.length || unclear.length ? unclear : ['휴가 내용을 찾지 못했어요'] }
}

function merge(old: Entry, e: Entry): Entry | null {
  if (JSON.stringify(old) === JSON.stringify(e)) return old
  if (old.op !== 'apply') return null
  return (e.op === 'cancel' && e.type === old.type) || (e.op === 'change' && e.from === old.type) ? e : null
}
