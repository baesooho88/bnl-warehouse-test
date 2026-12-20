import type { SupabaseClient } from '@supabase/supabase-js'
import { stepOf, type Progress } from './progress'

type Row = { bl: string; done_at: string | null; total: number; opened: number; inspected: number; repacked: number; no_repack: boolean }

/** RI를 시작한 B/L 전부. shortcut: 표 전체를 읽는다, 천 건이 넘으면 기간으로 자르기 */
export async function fetchProgress(client: SupabaseClient): Promise<Map<string, Progress>> {
  const { data, error } = await client.from('inspections').select('bl, done_at, total, opened, inspected, repacked, no_repack')
  if (error) throw new Error(error.message)
  return new Map((data as Row[]).map((r) => [r.bl, { total: r.total, counts: [r.opened, r.inspected, r.repacked], noRepack: r.no_repack, doneAt: r.done_at }]))
}

/** 직원·관리자 모두 가능(RLS). 세 단계가 다 끝났을 때만 완료 시각을 남긴다 */
export async function saveProgress(client: SupabaseClient, bl: string, p: Progress): Promise<void> {
  const [opened, inspected, repacked] = p.counts
  const { error } = !opened && !p.noRepack
    ? await client.from('inspections').delete().eq('bl', bl) // 모두 0이면 시작 전으로
    : await client.from('inspections').upsert({
      bl, total: p.total, opened, inspected, repacked, no_repack: p.noRepack,
      done_at: stepOf(p) === null ? new Date().toISOString() : null,
    }, { onConflict: 'bl' })
  if (error) throw new Error(error.message)
}

export function onProgressChange(client: SupabaseClient, cb: () => void): () => void {
  const channel = client
    .channel(`inspections:${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'inspections' }, () => cb())
    .subscribe()
  return () => { void client.removeChannel(channel) }
}
