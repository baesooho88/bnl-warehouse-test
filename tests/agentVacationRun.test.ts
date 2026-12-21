import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import type { Mail, MailBox } from '../agent/outlook'
import type { Entry } from '../agent/vacationMail'
import { decide, dueSlot, runVacations, type Calendar, type VacationDeps, type VacationState } from '../agent/vacationRun'
import type { EntryType } from '../src/vacation/calendar'
import type { Vacation } from '../src/vacation/vacations'

const T = '휴가 신청서 (홍길동)'
const row = (date: string, type: EntryType, name = '홍길동', id = 1): Vacation => ({ id, date, name, type, time: null })
const D = '2026-12-22'
const apply: Entry = { name: '홍길동', date: D, op: 'apply', type: '연차' }
const cancel: Entry = { ...apply, op: 'cancel' }
const change: Entry = { name: '홍길동', date: D, op: 'change', from: '연차', to: '오전반차' }

test.each<[Entry, EntryType | null, string]>([
  [apply, null, 'add'], [apply, '연차', 'keep'], [apply, '오전반차', 'ask'],
  [cancel, '연차', 'delete'], [cancel, null, 'keep'], [cancel, '오전반차', 'ask'],
  [change, '연차', 'change'], [change, '오전반차', 'keep'], [change, null, 'ask'], [change, '오후반차', 'ask'],
  [apply, '일정', 'ask'], [cancel, '일정', 'ask'], [change, '일정', 'ask'],
])('decide %#', (e, type, want) => {
  expect(decide(type ? row(D, type) : undefined, e)).toBe(want)
})

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m)
test('dueSlot: 가장 최근 확인 시각 하나, 실패하면 10분 뒤', () => {
  expect(dueSlot({}, at(21, 8, 59))).toBe('2026-12-20 14:00')
  expect(dueSlot({}, at(21, 9))).toBe('2026-12-21 09:00')
  expect(dueSlot({}, at(21, 14))).toBe('2026-12-21 14:00')
  expect(dueSlot({ doneSlot: '2026-12-21 09:00' }, at(21, 13, 59))).toBeNull()
  expect(dueSlot({ doneSlot: '2026-12-18 14:00' }, at(21, 9, 30))).toBe('2026-12-21 09:00')
  const triedAt = at(21, 9).toISOString()
  expect(dueSlot({ triedAt }, at(21, 9, 9))).toBeNull()
  expect(dueSlot({ triedAt }, at(21, 9, 10))).toBe('2026-12-21 09:00')
  expect(dueSlot({ triedAt: at(22, 9).toISOString() }, at(21, 9))).toBe('2026-12-21 09:00') // 시계가 뒤로 감
})

function setup(rows: Vacation[] = [], started = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-vac-'))
  const file = path.join(dir, 'vacation-state.json')
  if (started) fs.writeFileSync(file, JSON.stringify({ version: 1, seen: {}, touched: {} }))
  let clock = at(21, 9)
  let nextId = 100
  const mails: Mail[] = []
  const notices: string[] = []
  const logs: string[] = []
  const calls = { read: 0, connect: 0 }
  let failAdd = 0
  const calendar: Calendar = {
    people: async () => ['홍길동'],
    fetch: async (dates) => rows.filter((r) => dates.includes(r.date)).map((r) => ({ ...r })),
    add: async (v) => {
      if (failAdd > 0) { failAdd--; throw new Error('fetch failed') }
      if (rows.some((r) => r.date === v.date && r.name === v.name)) return 'duplicate'
      rows.push({ id: nextId++, time: null, ...v })
      return 'ok'
    },
    remove: async (v) => {
      const i = rows.findIndex((r) => r.id === v.id && r.type === v.type)
      if (i >= 0) rows.splice(i, 1)
      return i >= 0
    },
    change: async (v, to) => {
      const r = rows.find((x) => x.id === v.id && x.type === v.type)
      if (r) r.type = to
      return !!r
    },
  }
  const deps: VacationDeps = {
    dir, now: () => clock,
    read: (skip): MailBox => { calls.read++; return { status: 'ok', mails: mails.filter((m) => !m.id || !skip.includes(m.id)) } },
    connect: async () => { calls.connect++; return calendar },
    notify: (t) => { notices.push(t) }, log: (t) => { logs.push(t) },
  }
  return {
    dir, file, rows, calendar, deps, notices, logs, calls,
    mail: (id: string, body: string, received = at(21, 8).toISOString(), subject = T) => { mails.push({ id, subject, body, received }) },
    run: async (now: Date) => { clock = now; await runVacations(deps) },
    failAdd: (n: number) => { failAdd = n },
    state: () => JSON.parse(fs.readFileSync(file, 'utf8')) as VacationState,
    list: () => rows.map((r) => `${r.date} ${r.name} ${r.type}`).sort(),
  }
}

test('하루 두 번만 읽고, 같은 메일을 두 번 반영하지 않는다', async () => {
  const s = setup()
  s.mail('a', '12/22 (1일) 연차')
  await s.run(at(21, 9))
  expect(s.list()).toEqual(['2026-12-22 홍길동 연차'])
  expect(s.logs).toEqual(['휴가 추가 2026-12-22 홍길동 연차'])
  await s.run(at(21, 9, 30))
  await s.run(at(21, 13, 59))
  expect(s.calls.read).toBe(1)
  s.rows.length = 0 // 관리자가 앱에서 지움
  await s.run(at(21, 14))
  expect([s.calls.read, s.rows.length, s.notices.length]).toEqual([2, 0, 0])
})

test('기록 파일이 없으면 아웃룩을 읽지 않는다', async () => {
  const s = setup([], false)
  await s.run(at(21, 9))
  expect(s.calls.read).toBe(0)
  expect(fs.existsSync(s.file)).toBe(false)
})

test('새 메일이 없으면 연결하지 않지만 그 시각은 끝난 것이다', async () => {
  const s = setup()
  await s.run(at(21, 9))
  await s.run(at(21, 9, 20))
  expect(s.calls).toEqual({ read: 1, connect: 0 })
})

test('메일을 받은 순서대로 반영하고 삭제·변경은 알린다', async () => {
  const s = setup()
  s.mail('b', '12/22 연차 취소', at(21, 8, 30).toISOString())
  s.mail('a', '12/22 ~ 12/23 (2일) 연차', at(21, 8).toISOString())
  s.mail('c', '12/23 연차 > 오전반차 변경', at(21, 8, 40).toISOString())
  await s.run(at(21, 9))
  expect(s.list()).toEqual(['2026-12-23 홍길동 오전반차'])
  expect(s.notices).toHaveLength(2)
  expect(s.logs.slice(2)).toEqual(['휴가 삭제 2026-12-22 홍길동 연차', '휴가 변경 2026-12-23 홍길동 연차 → 오전반차'])
})

test('더 오래된 신청 메일이 늦게 들어와도 취소된 휴가가 되살아나지 않는다', async () => {
  const s = setup([row(D, '연차')])
  s.mail('cancel', '12/22 연차 취소', at(21, 8).toISOString())
  await s.run(at(21, 9))
  s.mail('old', '12/22 (1일) 연차', at(20, 8).toISOString())
  await s.run(at(21, 14))
  expect(s.rows).toEqual([])
  expect(s.notices).toHaveLength(2)
  expect(s.notices[1]).toContain('12.22 홍길동 연차: 더 나중 메일을')
})

test('달력에 없는 취소도 순서를 기억한다', async () => {
  const s = setup()
  s.mail('cancel', '12/22 연차 취소', at(21, 8).toISOString())
  await s.run(at(21, 9))
  s.mail('old', '12/22 (1일) 연차', at(20, 8).toISOString())
  await s.run(at(21, 14))
  expect(s.rows).toEqual([])
})

test('도중에 끊기면 알림은 남기고, 다음 실행에서 이어서 끝낸다', async () => {
  const s = setup([row(D, '연차')])
  s.mail('a', '12/22 연차 취소\n12/23 (1일) 연차')
  s.failAdd(1)
  await s.run(at(21, 9))
  expect([s.rows.length, s.notices.length]).toEqual([0, 1])
  expect(s.state().seen).toEqual({})
  expect(s.state().doneSlot).toBeUndefined()
  await s.run(at(21, 9, 9))
  expect(s.calls.read).toBe(1)
  await s.run(at(21, 9, 10))
  expect(s.list()).toEqual(['2026-12-23 홍길동 연차'])
  expect(s.notices).toHaveLength(1)
  expect(Object.keys(s.state().seen)).toEqual(['a'])
})

test('그 사이 누가 고친 휴가는 건드리지 않고 알린다', async () => {
  const s = setup([row(D, '연차'), row('2026-12-23', '연차', '홍길동', 2)])
  s.calendar.remove = async () => false
  s.calendar.change = async () => false
  s.mail('a', '12/22 연차 취소\n12/23 연차 > 오전반차 변경')
  await s.run(at(21, 9))
  expect(s.notices).toHaveLength(1)
  expect(s.notices[0]).toContain('12.22')
  expect(s.notices[0]).toContain('12.23')
  expect(Object.keys(s.state().seen)).toEqual(['a'])
})

test('불분명한 줄과 달력과 다른 줄을 메일마다 한 번에 알린다', async () => {
  const s = setup([row(D, '오전반차')])
  s.mail('a', '12/22 (1일) 연차\n12/23 (1일) 연차\n12/24 반차')
  await s.run(at(21, 9))
  expect(s.list()).toEqual(['2026-12-22 홍길동 오전반차', '2026-12-23 홍길동 연차'])
  expect(s.notices).toHaveLength(1)
  for (const part of [T, '12.22', '12/24 반차']) expect(s.notices[0]).toContain(part)
  await s.run(at(21, 14))
  expect(s.notices).toHaveLength(1)
})

test('고유 번호가 없는 메일은 반영하지 않고 한 번만 알린다', async () => {
  const s = setup()
  s.mail('', '12/22 (1일) 연차')
  await s.run(at(21, 9))
  await s.run(at(21, 14))
  await s.run(at(22, 9))
  expect([s.rows.length, s.notices.length]).toEqual([0, 1])
})

test('아웃룩이 꺼져 있으면 조용히 10분마다 다시 본다', async () => {
  const s = setup()
  const read = s.deps.read
  s.mail('a', '12/22 (1일) 연차')
  s.deps.read = () => { s.calls.read++; return { status: 'off' } }
  for (let m = 0; m < 30; m++) await s.run(at(21, 9, m))
  expect([s.calls.read, s.notices.length]).toEqual([3, 0])
  s.deps.read = read
  await s.run(at(21, 9, 30))
  expect(s.rows).toHaveLength(1)
})

test('폴더가 없으면 한 번만 알리고, 찾은 뒤 다시 없어지면 또 알린다', async () => {
  const s = setup()
  const read = s.deps.read
  s.deps.read = () => ({ status: 'no-folder' })
  await s.run(at(21, 9))
  await s.run(at(21, 9, 10))
  expect(s.notices).toHaveLength(1)
  s.deps.read = read
  await s.run(at(21, 9, 20))
  s.deps.read = () => ({ status: 'no-folder' })
  await s.run(at(21, 14))
  expect(s.notices).toHaveLength(2)
})

test('아웃룩이 답하지 않으면 60분 뒤 한 번 알리고, 다시 되면 초기화한다', async () => {
  const s = setup()
  const read = s.deps.read
  s.deps.read = () => { throw new Error('ETIMEDOUT') }
  for (let m = 0; m < 60; m += 10) await s.run(at(21, 9, m))
  expect(s.notices).toEqual([])
  await s.run(at(21, 10))
  await s.run(at(21, 11))
  expect(s.notices).toHaveLength(1)
  s.deps.read = read
  await s.run(at(21, 11, 10))
  expect(s.state().downSince).toBeUndefined()
  expect(s.state().downNotified).toBeUndefined()
})

test('로그인이 필요하면 하루 한 번 알리고 메일은 남겨 둔다', async () => {
  const s = setup()
  const connect = s.deps.connect
  s.mail('a', '12/22 (1일) 연차')
  s.deps.connect = async () => 'login'
  await s.run(at(21, 9))
  await s.run(at(21, 9, 10))
  expect(s.notices).toEqual(['휴가 등록이 멈췄어요. 다시 로그인해 주세요'])
  s.deps.connect = connect
  await s.run(at(21, 9, 20))
  expect(s.rows).toHaveLength(1)
})

test('오래된 기록은 지운다', async () => {
  const s = setup()
  fs.writeFileSync(s.file, JSON.stringify({
    version: 1, seen: { old: at(21 - 62, 9).toISOString(), keep: at(21 - 59, 9).toISOString() },
    touched: { '2026-10-20|홍길동': 'x', '2026-10-30|홍길동': 'x' },
  }))
  await s.run(at(21, 9))
  expect(Object.keys(s.state().seen)).toEqual(['keep'])
  expect(Object.keys(s.state().touched)).toEqual(['2026-10-30|홍길동'])
})

test('기록이 깨지면 던지고 덮어쓰지 않는다', async () => {
  const s = setup()
  fs.writeFileSync(s.file, '{깨짐')
  await expect(s.run(at(21, 9))).rejects.toThrow('vacation-state.json')
  expect(fs.readFileSync(s.file, 'utf8')).toBe('{깨짐')
  expect(s.calls.read).toBe(0)
})

test('서버에서는 지워졌는데 답을 못 받아도, 다음 실행에서 알리고 기록한다', async () => {
  const s = setup([row(D, '연차'), row('2026-12-23', '연차', '홍길동', 2)])
  const { remove, change: edit } = s.calendar
  s.calendar.remove = async (v) => { await remove(v); s.calendar.remove = remove; throw new Error('fetch failed') }
  s.calendar.change = async (v, to) => { await edit(v, to); s.calendar.change = edit; throw new Error('fetch failed') }
  s.mail('a', '12/22 연차 취소\n12/23 연차 > 오전반차 변경')
  await s.run(at(21, 9))
  await s.run(at(21, 9, 10))
  await s.run(at(21, 9, 20))
  expect(s.list()).toEqual(['2026-12-23 홍길동 오전반차'])
  expect(s.notices).toHaveLength(2)
  expect(s.logs.filter((l) => /^휴가 (삭제|변경)/.test(l))).toHaveLength(2)
  expect(s.state().pending).toBeUndefined()
})
test('확인할 메일은 알림이 실패해도 찾을 수 있게 제목을 기록하고, 줄이 많으면 몇 줄 더 있는지 알린다', async () => {
  const s = setup()
  s.mail('a', '12/22 반차\n12/23 반차\n12/24 반차\n12/28 반차\n12/29 반차')
  await s.run(at(21, 9))
  expect(s.logs.join()).toContain(T)
  expect(s.logs.join()).not.toContain('12/22 반차')
  expect(s.notices[0]).toContain('외 2줄')
})
