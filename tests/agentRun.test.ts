import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import type { FileInfo, Listing } from '../agent/plan'
import { FOLDERS } from '../agent/rules'
import { runOnce, type RunDeps } from '../agent/run'
import { createFakeRemote } from './helpers/fakeRemote'
import { fixtureBytes, readFixture } from './helpers/fixtures'

const T0 = new Date(2026, 10, 5, 9).getTime()
const OUT = '11.5 한화오션 일일출하요청서.xlsx'
const DISPATCH = '11.5 한화오션 일일출하요청서(편집).xlsx'
const SINHANG = '신항보세운송현황(2026.11.5).xlsx'

function dispatchBook(lines: string[]) {
  const wb = readFixture('outbound')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lines.map((l) => [l])), '배차')
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-run-'))
  const remote = createFakeRemote()
  const listing = Object.fromEntries(FOLDERS.map((k) => [k, []])) as unknown as Record<keyof Listing, FileInfo[]>
  const data = new Map<string, Uint8Array>()
  const notices: string[] = []
  const logs: string[] = []
  const seen = { connect: 0 }
  let min = 0
  const deps: RunDeps = {
    dir, now: () => new Date(T0 + min * 60_000),
    list: async () => structuredClone(listing),
    read: async (f) => data.get(f.path)!.slice().buffer,
    connect: async () => { seen.connect++; return { db: null as never, remote, saveRi: async () => {}, saveStock: async () => {} } },
    notify: (t) => { notices.push(t) }, log: (t) => { logs.push(t) },
  }
  const put = (key: keyof Listing, name: string, bytes: Uint8Array, mtime = 1) => {
    listing[key] = [...listing[key].filter((f) => f.name !== name), { name, path: `/${name}`, mtime: T0 + mtime, size: bytes.length }]
    data.set(`/${name}`, bytes)
  }
  /** n분 동안 매분 실행 */
  const tick = async (n = 1) => { for (let i = 0; i < n; i++) { min++; await runOnce(deps) } }
  const outbound = async () => (await remote.fetchAll()).outbound.filter((o) => o.baseDate === '2026-11-05')
  return { dir, remote, deps, put, tick, notices, logs, seen, outbound, skip: (m: number) => { min += m } }
}

test('새 출고 파일을 한 번만 저장한다', async () => {
  const s = setup()
  await s.tick()
  s.put('출고', OUT, fixtureBytes('outbound'))
  await s.tick(3)
  expect(s.remote.calls.replaceDays).toBe(1)
  expect((await s.outbound()).length).toBeGreaterThan(0)
  expect(s.notices).toEqual([])
})

test('올릴 것이 없으면 연결하지 않는다', async () => {
  const s = setup()
  s.put('출고', OUT, fixtureBytes('outbound'))
  await s.tick(3)
  expect(s.seen.connect).toBe(0)
})

test('로그인이 풀리면 파일을 남기고 하루 한 번 알린다', async () => {
  const s = setup()
  const connect = s.deps.connect
  await s.tick()
  s.put('출고', OUT, fixtureBytes('outbound'))
  s.deps.connect = async () => 'login'
  await s.tick(3)
  expect(s.notices).toEqual(['자동 업로드가 멈췄어요. 다시 로그인해 주세요'])
  s.skip(24 * 60)
  await s.tick(2)
  expect(s.notices).toHaveLength(2)
  s.deps.connect = connect
  await s.tick()
  expect(s.remote.calls.replaceDays).toBe(1)
})

test('인터넷이 끊겨 연결하지 못하면 실패로 적고 다시 시도한다', async () => {
  const s = setup()
  const connect = s.deps.connect
  await s.tick()
  s.put('출고', OUT, fixtureBytes('outbound'))
  s.deps.connect = async () => { throw new Error('fetch failed') }
  await s.tick(3)
  s.deps.connect = connect
  await s.tick()
  expect(s.remote.calls.replaceDays).toBe(1)
  expect(s.notices).toEqual([])
})

test('한 파일의 실패가 다른 파일을 막지 않는다', async () => {
  const s = setup()
  await s.tick()
  s.put('신항', SINHANG, fixtureBytes('sinhang'))
  s.put('출고', OUT, fixtureBytes('outbound'))
  s.remote.failNext('replaceDays')
  await s.tick(2)
  const first = await s.remote.fetchAll()
  expect([first.inbound.length > 0, first.outbound.length > 0]).toEqual([false, true])
  await s.tick()
  expect((await s.remote.fetchAll()).inbound.length).toBeGreaterThan(0)
})

test('배차가 먼저 오면 출고 뒤에 붙고, 출고표를 다시 올려도 배차가 남는다', async () => {
  const s = setup()
  await s.tick()
  s.put('배차', DISPATCH, dispatchBook(['당착', '1 : 5TX1']))
  await s.tick(2)
  expect(await s.outbound()).toEqual([])
  s.put('출고', OUT, fixtureBytes('outbound'))
  await s.tick(2)
  const vehicles = async () => (await s.outbound()).find((o) => o.seq === 1)?.dispatch?.vehicles
  expect(await vehicles()).toBe('5T×1')
  s.put('출고', OUT, fixtureBytes('outbound'), 9)
  await s.tick(2)
  expect(s.remote.calls.replaceDays).toBe(3)
  expect(await vehicles()).toBe('5T×1')
})

test('배차 탭이 아직 없는 편집본은 출고를 덮지 않고 기다린다', async () => {
  const s = setup()
  await s.tick()
  s.put('출고', OUT, fixtureBytes('outbound'))
  await s.tick(2)
  s.put('배차', DISPATCH, fixtureBytes('outbound')) // 출고표를 복사만 한 상태
  await s.tick(80)
  expect(s.remote.calls.replaceDays).toBe(1)
  expect(s.notices).toEqual([])
  expect(s.logs.filter((l) => l.includes('배차 탭을 기다려요'))).toHaveLength(1)
  s.put('배차', DISPATCH, dispatchBook(['당착', '1 : 5TX1']), 5)
  await s.tick(2)
  expect((await s.outbound()).find((o) => o.seq === 1)?.dispatch?.vehicles).toBe('5T×1')
})

test('모르는 양식의 탭이 있는 편집본은 알린다(배차표 머리줄이 또 바뀌었을 수 있다)', async () => {
  const s = setup()
  await s.tick()
  const wb = readFixture('outbound')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['내일 가는 것'], ['1 : 5TX1']]), 'Sheet1')
  s.put('배차', DISPATCH, new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })))
  await s.tick(12)
  expect(s.remote.calls.replaceDays).toBe(0)
  expect(s.notices).toHaveLength(1)
})

test('폴더와 내용이 다른 파일은 저장하지 않는다', async () => {
  const s = setup()
  await s.tick()
  s.put('출고', OUT, dispatchBook(['당착', '1 : 5TX1'])) // 출고 폴더에 배차 탭이 있는 파일
  s.put('북항', '북항보세운송현황(2026.11.5).xlsx', fixtureBytes('sinhang'))
  await s.tick(12)
  expect(s.remote.calls.replaceDays).toBe(0)
  expect(s.notices).toHaveLength(2)
})

test('연도 없는 시트의 연도는 파일이 저장된 때를 기준으로 한다', async () => {
  const s = setup()
  await s.tick()
  s.skip(200 * 24 * 60) // 2027년 5월: 오래된 파일이 폴더로 돌아옴
  s.put('출고', OUT, fixtureBytes('outbound'))
  await s.tick(2)
  expect((await s.outbound()).length).toBeGreaterThan(0)
})

test('읽는 도중 바뀐 파일은 미룬다', async () => {
  const s = setup()
  const read = s.deps.read
  await s.tick()
  s.put('출고', OUT, fixtureBytes('outbound'))
  s.deps.read = async () => null
  await s.tick(2)
  expect(s.remote.calls.replaceDays).toBe(0)
  s.deps.read = read
  await s.tick()
  expect(s.remote.calls.replaceDays).toBe(1)
})

test('기록이 깨지면 올리지 않고 던진다', async () => {
  const s = setup()
  s.put('출고', OUT, fixtureBytes('outbound'))
  fs.writeFileSync(path.join(s.dir, 'state.json'), '{깨짐')
  await expect(runOnce(s.deps)).rejects.toThrow('기록 파일')
  expect(s.seen.connect).toBe(0)
  expect(fs.readFileSync(path.join(s.dir, 'state.json'), 'utf8')).toBe('{깨짐')
})

test('경고 원문은 알림에만 있고 로그에는 없다', async () => {
  const s = setup()
  await s.tick()
  s.put('출고', OUT, fixtureBytes('outbound'))
  s.put('배차', DISPATCH, dispatchBook(['당착', '1 : 5TX1', '비밀 메모 줄']))
  await s.tick(2)
  expect(s.notices.join()).toContain('비밀 메모 줄')
  expect(s.logs.join()).not.toContain('비밀 메모 줄')
  expect(s.logs.join()).toContain('경고 있음')
})
