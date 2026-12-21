import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'vitest'
import { addVacation, changeTypeIf, deleteVacationIf, fetchDates, recentNames, updateVacation } from '../src/vacation/vacations'

// insert/select 결과만 정해 두는 최소 가짜 client
function fakeClient(result: { error?: { code: string; message: string } | null; data?: unknown[] }) {
  const inserted: unknown[] = []
  const chain = { order: () => chain, limit: async () => ({ data: result.data ?? [], error: null }) }
  const client = {
    from: () => ({
      insert: async (row: unknown) => { inserted.push(row); return { error: result.error ?? null } },
      update: (row: unknown) => ({ eq: async (_c: string, id: number) => { inserted.push({ update: row, id }); return { error: result.error ?? null } } }),
      select: () => chain,
    }),
  } as unknown as SupabaseClient
  return { client, inserted }
}

test('같은 날 같은 이름(23505) → duplicate', async () => {
  const { client } = fakeClient({ error: { code: '23505', message: 'dup' } })
  expect(await addVacation(client, { date: '2099-01-01', name: '테스트A', type: '연차' })).toBe('duplicate')
})
test('다른 오류는 throw', async () => {
  const { client } = fakeClient({ error: { code: '42501', message: 'denied' } })
  await expect(addVacation(client, { date: '2099-01-01', name: '테스트A', type: '연차' })).rejects.toThrow()
})
test('이름은 앞뒤 공백을 지워 저장, 빈 이름은 보내지 않고 throw', async () => {
  const { client, inserted } = fakeClient({})
  expect(await addVacation(client, { date: '2099-01-01', name: '  테스트A ', type: '오전반차' })).toBe('ok')
  expect(inserted).toEqual([{ date: '2099-01-01', name: '테스트A', type: '오전반차' }])
  await expect(addVacation(client, { date: '2099-01-01', name: '   ', type: '연차' })).rejects.toThrow()
  expect(inserted.length).toBe(1)
})
test('recentNames: 순서 유지 중복 제거', async () => {
  const { client } = fakeClient({ data: [{ name: '테스트A' }, { name: '테스트B' }, { name: '테스트A' }] })
  expect(await recentNames(client)).toEqual(['테스트A', '테스트B'])
})

test('일정: 시간과 30자 내용을 그대로 보낸다', async () => {
  const { client, inserted } = fakeClient({})
  expect(await addVacation(client, { date: '2099-01-01', name: '가'.repeat(30), type: '일정', time: '10:00' })).toBe('ok')
  expect(inserted).toEqual([{ date: '2099-01-01', name: '가'.repeat(30), type: '일정', time: '10:00' }])
})
test('recentNames: 일정 내용은 이름 추천에서 뺀다', async () => {
  const { client } = fakeClient({ data: [{ name: '테스트A', type: '연차' }, { name: '방문 일정', type: '일정' }] })
  expect(await recentNames(client)).toEqual(['테스트A'])
})

test('수정: 같은 규칙(이름 정리·중복)으로 그 줄만 바꾼다', async () => {
  const ok = fakeClient({})
  expect(await updateVacation(ok.client, 7, { date: '2099-01-01', name: ' 테스트B ', type: '오후반차' })).toBe('ok')
  expect(await updateVacation(ok.client, 8, { date: '2099-01-01', name: '방문', type: '일정', time: '' })).toBe('ok')
  expect(ok.inserted).toEqual([
    { update: { name: '테스트B', type: '오후반차', time: null }, id: 7 },
    { update: { name: '방문', type: '일정', time: null }, id: 8 },
  ])
  const dup = fakeClient({ error: { code: '23505', message: 'dup' } })
  expect(await updateVacation(dup.client, 7, { date: '2099-01-01', name: '테스트A', type: '연차' })).toBe('duplicate')
})

// 조건(eq)과 결과만 보는 가짜 client
function condClient(result: { data?: unknown[]; error?: { message: string } }) {
  const calls: unknown[] = []
  const chain = {
    eq: (c: string, v: unknown) => { calls.push([c, v]); return chain },
    in: async (c: string, v: unknown) => { calls.push([c, v]); return { data: result.data ?? null, error: result.error ?? null } },
    select: () => chain,
    then: (ok: (r: unknown) => unknown) => ok({ data: result.data ?? null, error: result.error ?? null }),
  }
  const client = { from: () => ({ delete: () => { calls.push('delete'); return chain }, update: (r: unknown) => { calls.push(r); return chain }, select: () => chain }) } as unknown as SupabaseClient
  return { client, calls }
}

test('조건부 삭제·변경: 번호와 종류가 모두 맞는 줄만, 바뀐 줄이 없으면 false', async () => {
  const v = { id: 7, type: '연차' as const }
  const del = condClient({ data: [{ id: 7 }] })
  expect(await deleteVacationIf(del.client, v)).toBe(true)
  expect(del.calls).toEqual(['delete', ['id', 7], ['type', '연차']])
  const change = condClient({ data: [{ id: 7 }] })
  expect(await changeTypeIf(change.client, v, '오전반차')).toBe(true)
  expect(change.calls).toEqual([{ type: '오전반차' }, ['id', 7], ['type', '연차']])
  expect(await deleteVacationIf(condClient({ data: [] }).client, v)).toBe(false)
  expect(await changeTypeIf(condClient({ data: [] }).client, v, '오전반차')).toBe(false)
  const bad = condClient({ error: { message: 'x' } }).client
  await expect(deleteVacationIf(bad, v)).rejects.toThrow()
  await expect(changeTypeIf(bad, v, '오전반차')).rejects.toThrow()
})
test('fetchDates: 그 날짜들만 읽고 오류는 던진다', async () => {
  const c = condClient({ data: [{ id: 1 }] })
  expect(await fetchDates(c.client, ['2099-01-01', '2099-01-05'])).toEqual([{ id: 1 }])
  expect(c.calls).toEqual([['date', ['2099-01-01', '2099-01-05']]])
  await expect(fetchDates(condClient({ error: { message: 'x' } }).client, ['2099-01-01'])).rejects.toThrow()
})
