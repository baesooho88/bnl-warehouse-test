import { describe, expect, test } from 'vitest'
import { plan, settle, type FileInfo, type Job, type Listing, type State } from '../agent/plan'
import { FOLDERS, type FolderKey } from '../agent/rules'

const T0 = new Date(2026, 11, 21, 9).getTime()
const MIN = 60_000
const at = (min: number) => new Date(T0 + min * MIN)
// 저장 시각은 어제부터 센다(연도 없는 이름의 연도를 저장 시각으로 정한다)
const SAVED = T0 - 1440 * MIN
const f = (name: string, mtime = 1, size = 10): FileInfo => ({ name, path: `/${name}`, mtime: SAVED + mtime, size })
const list = (x: Partial<Listing>): Listing => ({ ...(Object.fromEntries(FOLDERS.map((k) => [k, []])) as unknown as Listing), ...x })
const sin = (d: string, mtime = 1, rev = '') => f(`신항보세운송현황(2026.12.${d})${rev}.xlsx`, mtime)
const ok = [{ level: 'ok' as const, text: '✅' }]
const bad = [{ level: 'error' as const, text: '❌ 저장 실패' }]

/** 프로그램 한 대: 실행마다 기록을 이어 간다. result로 업로드 결과를 정한다. */
function agent(first: Partial<Listing> = {}) {
  let state: State = { version: 1, folders: {}, down: {} }
  const run = (min: number, l: Partial<Listing>, result: (j: Job) => typeof ok | typeof bad | { level: 'warn'; text: string }[] = () => ok) => {
    const p = plan(state, list(l), at(min))
    state = p.state
    const notices = [...p.notices]
    for (const j of p.jobs) { const r = settle(state, j, result(j), at(min)); state = r.state; notices.push(...r.notices) }
    return { jobs: p.jobs.map((j) => j.file.name), keys: p.jobs.map((j) => j.key), notices }
  }
  const boot = run(0, first)
  return { run, boot, state: () => state }
}

describe('찾기', () => {
  test('첫 실행은 아무것도 올리지 않는다', () => {
    const l = { 신항: [sin('21')], RI: [f('RI 준비자재(2026.12.21).xlsx')] }
    const a = agent(l)
    expect(a.boot.jobs).toEqual([])
    expect(a.run(1, l).jobs).toEqual([])
    expect(a.run(2, l).jobs).toEqual([])
  })
  test('새 파일은 두 번째 실행에서 한 번만 올린다', () => {
    const a = agent({ 신항: [sin('21')] })
    const l = { 신항: [sin('21'), sin('22', 5)] }
    expect(a.run(1, l).jobs).toEqual([])
    expect(a.run(2, l).jobs).toEqual([sin('22').name])
    expect(a.run(3, l).jobs).toEqual([])
  })
  test('저장 중이면 멈출 때까지 미룬다', () => {
    const a = agent()
    const s = (size: number) => ({ RI: [f('RI 준비자재(2026.12.21).xlsx', 5, size)] })
    expect(a.run(1, s(1)).jobs).toEqual([])
    expect(a.run(2, s(2)).jobs).toEqual([])
    expect(a.run(3, s(3)).jobs).toEqual([])
    expect(a.run(4, s(3)).jobs).toHaveLength(1)
  })
  test('다시 저장된 최신 파일을 올린다', () => {
    const a = agent({ 신항: [sin('22', 5)] })
    const l = { 신항: [sin('22', 9)] }
    a.run(1, l)
    expect(a.run(2, l).jobs).toHaveLength(1)
  })
  test('작업 순서: 출고 다음 배차', () => {
    const a = agent()
    const l = { 배차: [f('12.21 한화오션 일일출하요청서(편집).xlsx')], 출고: [f('12.21 한화오션 일일출하요청서.xlsx')] }
    a.run(1, l)
    expect(a.run(2, l).keys).toEqual(['출고', '배차'] satisfies FolderKey[])
  })
})

describe('최신만 / 날짜마다', () => {
  test('옛 날짜 재저장은 건너뛴다', () => {
    const a = agent({ 신항: [sin('21', 1), sin('22', 2)] })
    const l = { 신항: [sin('21', 99), sin('22', 2)] }
    a.run(1, l)
    expect(a.run(2, l).jobs).toEqual([])
  })
  test('같은 날짜는 나중에 저장된 것', () => {
    const newer = { 신항: [sin('21', 5), sin('21', 8, 'Rev.1')] }
    const a = agent({ 신항: [sin('21', 5)] })
    a.run(1, newer)
    expect(a.run(2, newer).jobs).toEqual([sin('21', 8, 'Rev.1').name])
    const older = { 신항: [sin('21', 5), sin('21', 3, 'Rev.1')] }
    const b = agent({ 신항: [sin('21', 5)] })
    b.run(1, older)
    expect(b.run(2, older).jobs).toEqual([])
  })
  test('한꺼번에 여러 개면 가장 최신 하나만', () => {
    const a = agent()
    const l = { 신항: [sin('22', 5), sin('21', 6)] }
    a.run(1, l)
    expect(a.run(2, l).jobs).toEqual([sin('22').name])
    expect(a.run(3, l).jobs).toEqual([])
  })
  test('RI와 배차는 옛 날짜 재저장도 올린다', () => {
    const mk = (m: number) => ({ RI: [f('RI 준비자재(2026.12.18).xlsx', m), f('RI 준비자재(2026.12.21).xlsx')], 배차: [f('12.17 한화오션 일일출하요청서(편집).xlsx', m), f('12.21 한화오션 일일출하요청서 편집.xlsx')] })
    const a = agent(mk(1))
    a.run(1, mk(9))
    expect(a.run(2, mk(9)).jobs).toEqual(['12.17 한화오션 일일출하요청서(편집).xlsx', 'RI 준비자재(2026.12.18).xlsx'])
  })
  test('14일 넘게 뒤인 날짜는 올리지 않고 한 번 알린다', () => {
    const a = agent()
    const l = { RI: [f('RI 준비자재(2027.1.5).xlsx'), f('RI 준비자재(2027.1.4).xlsx')] }
    a.run(1, l)
    const r = a.run(2, l)
    expect(r.jobs).toEqual(['RI 준비자재(2027.1.4).xlsx'])
    expect(r.notices).toHaveLength(1)
    expect(a.run(3, l)).toMatchObject({ jobs: [], notices: [] })
  })
  test('멀었던 날짜가 가까워지면 올린다', () => {
    const a = agent()
    const l = { RI: [f('RI 준비자재(2027.1.5).xlsx')] }
    a.run(1, l)
    expect(a.run(2, l)).toMatchObject({ jobs: [], notices: [expect.any(String)] })
    expect(a.run(1441, l).jobs).toEqual([l.RI[0].name])
  })
  test('지난 1월에 저장된 1.4 파일은 내년이 아니라 올해 파일이다', () => {
    const old = { ...f('1.4.xlsx'), mtime: new Date(2026, 0, 4, 17).getTime() }
    const a = agent({ 재고: [old, f('12.18.xlsx')] })
    expect(a.state().folders.재고?.applied?.date).toBe('2026-12-18')
    const l = { 재고: [old, f('12.18.xlsx'), f('12.21.xlsx', 5)] }
    a.run(1, l)
    expect(a.run(2, l).jobs).toEqual(['12.21.xlsx'])
  })
  test('처음부터 있던 먼 미래 파일이 최신 기준이 되지 않는다', () => {
    const typo = f('신항보세운송현황(2027.12.21).xlsx')
    const a = agent({ 신항: [typo] })
    const l = { 신항: [typo, sin('22', 5)] }
    a.run(1, l)
    expect(a.run(2, l).jobs).toEqual([sin('22').name])
  })
})

describe('폴더 연결', () => {
  const many = { 신항: ['17', '18', '19', '21', '22'].map((d) => sin(d)) }
  test('처음에 끊겨 있던 폴더는 처음 보일 때 기준을 잡는다', () => {
    const a = agent({ 신항: null })
    expect(a.run(1, many).jobs).toEqual([])
    expect(a.run(2, many).jobs).toEqual([])
    expect(a.run(3, many).jobs).toEqual([])
  })
  test('끊겼다 돌아와도 다시 올리지 않는다', () => {
    const a = agent(many)
    a.run(1, { 신항: null })
    expect(a.run(2, many).jobs).toEqual([])
    expect(a.run(3, many).jobs).toEqual([])
  })
  test('30분 넘게 끊기면 한 번 알리고, 돌아오면 새로 센다', () => {
    const a = agent(many)
    const down = { 신항: null }
    a.run(1, down)
    expect(a.run(30, down).notices).toEqual([])
    expect(a.run(32, down).notices).toHaveLength(1)
    expect(a.run(41, down).notices).toEqual([])
    a.run(42, many)
    expect(a.run(43, down).notices).toEqual([])
    expect(a.run(74, down).notices).toHaveLength(1)
  })
  test('옮겨진 파일은 기록에서 빠지고, 돌아와도 최신 자료를 덮지 않는다', () => {
    const a = agent(many)
    a.run(1, { 신항: [] })
    expect(a.state().folders.신항).toMatchObject({ files: {}, applied: { date: '2026-12-22' } })
    a.run(2, many)
    expect(a.run(3, many).jobs).toEqual([])
  })
})

describe('실패', () => {
  const l = { 신항: [sin('21', 5)] }
  test('10분까지 매번, 그 뒤 1시간마다, 알림은 한 번', () => {
    const a = agent()
    a.run(1, l)
    const fail = (min: number) => a.run(min, l, () => bad)
    expect(fail(2)).toMatchObject({ jobs: [l.신항[0].name], notices: [] })
    for (const m of [3, 6, 11]) expect(fail(m)).toMatchObject({ jobs: [l.신항[0].name], notices: [] })
    expect(fail(12).notices).toHaveLength(1)
    expect(fail(42).jobs).toEqual([])
    expect(fail(73)).toMatchObject({ jobs: [l.신항[0].name], notices: [] })
    expect(fail(100).jobs).toEqual([])
  })
  test('다시 저장되면 처음부터', () => {
    const a = agent()
    a.run(1, l)
    for (const m of [2, 11, 12]) a.run(m, l, () => bad)
    const again = { 신항: [sin('21', 7)] }
    a.run(13, again)
    expect(a.run(14, again, () => bad)).toMatchObject({ jobs: [l.신항[0].name], notices: [] })
    expect(a.run(15, again).jobs).toHaveLength(1)
  })
  test('최신만: 더 새 파일이 올라가면 실패한 옛 파일은 그만', () => {
    const a = agent()
    a.run(1, l)
    a.run(2, l, () => bad)
    const both = { 신항: [...l.신항, sin('22', 6)] }
    a.run(3, both, () => bad)
    expect(a.run(4, both).jobs).toEqual([sin('22').name])
    expect(a.run(5, both).jobs).toEqual([])
    expect(a.run(120, both).jobs).toEqual([])
  })
  test('최신만: 더 새 파일이 계속 실패하면 그다음 최신을 올린다', () => {
    const a = agent()
    const both = { 신항: [sin('21', 5), sin('22', 6)] }
    const r = (j: Job) => (j.date === '2026-12-22' ? bad : ok)
    a.run(1, both)
    for (const m of [2, 11, 12]) a.run(m, both, r)
    expect(a.run(13, both, r).jobs).toEqual([sin('21').name])
    expect(a.run(73, both).jobs).toEqual([sin('22').name])
  })
  test('경고는 알리고 완료로 본다', () => {
    const a = agent()
    a.run(1, l)
    expect(a.run(2, l, () => [{ level: 'warn', text: '⚠️ 읽지 못한 줄' }]).notices).toEqual(['⚠️ 읽지 못한 줄'])
    expect(a.run(3, l).jobs).toEqual([])
  })
})
