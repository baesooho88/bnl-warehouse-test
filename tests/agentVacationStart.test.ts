import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import type { Mail } from '../agent/outlook'
import { runVacations, saveVacationState, type Calendar } from '../agent/vacationRun'
import { guarded, preview, start } from '../agent/vacationStart'
import type { EntryType, VacationType } from '../src/vacation/calendar'
import type { Vacation } from '../src/vacation/vacations'

const NOW = new Date(2026, 11, 21, 16)
const PEOPLE = new Set(['홍길동'])
let n = 0
const mail = (body: string, h: number, id = `m${n++}`): Mail => ({ id, subject: '휴가 신청서 (홍길동)', body, received: new Date(2026, 11, 21, h).toISOString() })
const row = (date: string, type: EntryType): Vacation => ({ id: 1, date, name: '홍길동', type, time: null })
const hong = (date: string, type: VacationType) => ({ date, name: '홍길동', type })

function memory(rows: { date: string; name: string; type: VacationType }[] = []) {
  const calendar: Calendar = {
    people: async () => ['홍길동'],
    fetch: async () => [],
    add: async (v) => { if (rows.some((r) => r.date === v.date && r.name === v.name)) return 'duplicate'; rows.push(v); return 'ok' },
    remove: async () => false, change: async () => false,
  }
  return { rows, calendar }
}

test('목록: 취소된 것, 지난 것, 이미 있는 것은 빠진다', () => {
  const r = preview([
    mail('12/24 연차 취소', 9), // 받은 순서와 다르게 들어 있어도
    mail('12/24 (1일) 연차\n12/28 (1일) 연차\n12/18 (1일) 연차\n12/29 (1일) 연차', 8),
    mail('12/30 (1일) 연차', 10), mail('12/30 연차 > 오전반차 변경', 11),
  ], [row('2026-12-28', '연차')], NOW, PEOPLE)
  expect(r.preview.rows).toEqual([hong('2026-12-29', '연차'), hong('2026-12-30', '오전반차')])
  expect([r.clear, r.unclear, r.differs]).toEqual([4, [], []])
})

test('목록: 달력과 다르거나 취소됐는데 남은 휴가를 따로 보여 준다', () => {
  const r = preview([mail('12/24 (1일) 연차\n12/28 (1일) 연차', 8), mail('12/28 연차 취소', 9)],
    [row('2026-12-24', '오전반차'), row('2026-12-28', '연차')], NOW, PEOPLE)
  expect(r.preview.rows).toEqual([])
  expect(r.differs).toHaveLength(2)
  expect(r.differs[0]).toContain('12.24')
  expect(r.differs[1]).toContain('취소')
})

test('목록: 불분명한 줄, 서로 어긋난 메일, 고유 번호 없는 메일은 확인할 메일이다', () => {
  const r = preview([mail('12/24 반차', 8), mail('12/28 (1일) 연차', 9), mail('12/28 (0.5일) 오전반차', 10), mail('12/29 (1일) 연차', 11, '')], [], NOW, PEOPLE)
  expect(r.preview.rows).toEqual([hong('2026-12-28', '연차')])
  expect(r.unclear).toHaveLength(3)
  expect(r.clear).toBe(1)
})

const rows = [hong('2026-12-24', '연차'), hong('2026-12-28', '연차'), hong('2026-12-29', '연차')]
const list = { made: NOW.toISOString(), rows, seen: { a: 'x' }, touched: { k: 'y' } }

test('시작: 고른 번호만 빼고 넣는다. 이미 있으면 건너뛴다', async () => {
  const m = memory([rows[0]])
  expect(await start(list, [2], m.calendar, NOW)).toEqual({ version: 1, seen: { a: 'x' }, touched: { k: 'y' } })
  expect(m.rows).toEqual([rows[0], rows[2]])
})

test('시작: 틀린 번호나 하루 지난 목록이면 아무것도 넣지 않는다', async () => {
  const m = memory()
  for (const bad of [[4], [0], [NaN], [1.5]]) await expect(start(list, bad, m.calendar, NOW)).rejects.toThrow('번호')
  await expect(start(list, [], m.calendar, new Date(+NOW + 25 * 3600_000))).rejects.toThrow('하루')
  expect(m.rows).toEqual([])
})

test('목록을 만든 뒤 온 메일은 켠 다음 처리된다', async () => {
  const before = mail('12/24 (1일) 연차', 8)
  const later = mail('12/28 (1일) 연차', 15)
  const { preview: p } = preview([before], [], NOW, PEOPLE)
  const m = memory()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-start-'))
  saveVacationState(dir, await start(p, [1], m.calendar, NOW))
  await runVacations({ dir, now: () => NOW, read: () => ({ status: 'ok', mails: [before, later] }), connect: async () => m.calendar, notify: () => {}, log: () => {} })
  expect(m.rows).toEqual([hong('2026-12-28', '연차')])
})

test('두 단계가 서로 다른 오류로 계속 실패해도 각각 하루 한 번만 알린다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-guard-'))
  const said: string[] = []
  const tick = async (now: Date) => {
    for (const k of ['a', 'b']) await guarded(path.join(dir, `${k}.json`), async () => { throw new Error(k) }, (t) => { said.push(t) }, now)
  }
  await tick(NOW)
  await tick(NOW)
  expect(said).toEqual(['a', 'b'])
  await tick(new Date(+NOW + 24 * 3600_000))
  expect(said).toHaveLength(4)
})
