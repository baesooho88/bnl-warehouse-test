import type { SupabaseClient } from '@supabase/supabase-js'
import { monthBounds, normalizeName, type EntryType, type VacationType } from './calendar'

export interface Vacation {
  id: number
  date: string
  name: string // 휴가: 이름, 일정: 내용
  type: EntryType
  time: string | null // 일정 시각 'HH:MM'(선택), 휴가는 null
}

/** 그 달(1일~말일) 휴가, 날짜·이름 순 */
export async function fetchMonth(client: SupabaseClient, ym: string): Promise<Vacation[]> {
  const { from, to } = monthBounds(ym)
  const { data, error } = await client.from('vacations').select('id, date, name, type, time').gte('date', from).lte('date', to).order('date').order('name')
  if (error) throw new Error(error.message)
  return data as Vacation[]
}

/** 관리자 전용(RLS). 같은 날 같은 이름이면 'duplicate'. */
export async function addVacation(client: SupabaseClient, v: { date: string; name: string; type: EntryType; time?: string | null }): Promise<'ok' | 'duplicate'> {
  const event = v.type === '일정'
  const name = normalizeName(v.name, event ? 30 : 20)
  if (!name) throw new Error('이름이 비었거나 너무 길어요')
  const { error } = await client.from('vacations').insert(event ? { date: v.date, name, type: v.type, time: v.time || null } : { date: v.date, name, type: v.type })
  if (error?.code === '23505') return 'duplicate'
  if (error) throw new Error(error.message)
  return 'ok'
}

/** 관리자 전용(RLS). 날짜는 그대로, 이름·종류·시간만 바꾼다. 같은 날 같은 이름이 있으면 'duplicate'. */
export async function updateVacation(client: SupabaseClient, id: number, v: { date: string; name: string; type: EntryType; time?: string | null }): Promise<'ok' | 'duplicate'> {
  const event = v.type === '일정'
  const name = normalizeName(v.name, event ? 30 : 20)
  if (!name) throw new Error('이름이 비었거나 너무 길어요')
  const { error } = await client.from('vacations').update({ name, type: v.type, time: event ? v.time || null : null }).eq('id', id)
  if (error?.code === '23505') return 'duplicate'
  if (error) throw new Error(error.message)
  return 'ok'
}

export async function deleteVacation(client: SupabaseClient, id: number): Promise<void> {
  const { error } = await client.from('vacations').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

/** 자동완성용: 최근 200줄의 이름, 중복 제거 */
export async function recentNames(client: SupabaseClient): Promise<string[]> {
  const { data, error } = await client.from('vacations').select('name, type').order('id', { ascending: false }).limit(200)
  if (error) throw new Error(error.message)
  return [...new Set((data as { name: string; type: string }[]).filter((r) => r.type !== '일정').map((r) => r.name))]
}

/** 휴가 표가 바뀌면 cb. 해제 함수를 돌려준다. */
export function onVacationChange(client: SupabaseClient, cb: () => void): () => void {
  const channel = client
    .channel(`vacations:${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'vacations' }, () => cb())
    .subscribe()
  return () => { void client.removeChannel(channel) }
}

export async function fetchDates(client: SupabaseClient, dates: string[]): Promise<Vacation[]> {
  const { data, error } = await client.from('vacations').select('id, date, name, type, time').in('date', dates)
  if (error) throw new Error(error.message)
  return data as Vacation[]
}

/** 읽었을 때의 번호와 종류가 그대로일 때만 지운다. 그 사이 바뀌었으면 false. */
export async function deleteVacationIf(client: SupabaseClient, v: Pick<Vacation, 'id' | 'type'>): Promise<boolean> {
  const { data, error } = await client.from('vacations').delete().eq('id', v.id).eq('type', v.type).select('id')
  if (error) throw new Error(error.message)
  return data.length > 0
}

/** 읽었을 때의 번호와 종류가 그대로일 때만 종류를 바꾼다. 그 사이 바뀌었으면 false. */
export async function changeTypeIf(client: SupabaseClient, v: Pick<Vacation, 'id' | 'type'>, to: VacationType): Promise<boolean> {
  const { data, error } = await client.from('vacations').update({ type: to }).eq('id', v.id).eq('type', v.type).select('id')
  if (error) throw new Error(error.message)
  return data.length > 0
}
