import type { SupabaseClient } from '@supabase/supabase-js'
import type { Outbound } from '../domain/types'

export interface Comment { id: number; bl: string; body: string; author: string | null; author_name: string; created_at: string }
export type CommentMap = Map<string, Comment[]>
export const MAX_COMMENT = 500 // 서버 표의 check와 같은 값

/** B/L마다 새 것부터 */
export async function fetchComments(client: SupabaseClient, bls: string[]): Promise<CommentMap> {
  const map: CommentMap = new Map()
  if (!bls.length) return map
  const { data, error } = await client.from('bl_comments').select('id, bl, body, author, author_name, created_at').in('bl', bls).order('id', { ascending: false })
  if (error) throw new Error(error.message)
  for (const c of data as Comment[]) map.set(c.bl, [...(map.get(c.bl) ?? []), c])
  return map
}

/** 코멘트 창을 연 카드. 새 코멘트는 keys의 맨 앞에 붙고, 보이는 것은 keys 전부의 것 */
export interface Talk { keys: string[]; title: string }

/**
 * 출고 카드의 코멘트 자리: 그 날짜의 출고번호가 먼저, 그다음 B/L(입고·RI에서 쓴 것도 보이게).
 * 같은 B/L이 여러 날 나눠 나가므로 새 코멘트는 날짜와 번호에 붙인다. 배차가 바뀌면 그 번호가 실린 차를 따라간다.
 */
export const outKeys = (items: Outbound[]) => [
  ...items.flatMap((x) => (x.seq === null ? [] : [`OUT|${x.baseDate}|${x.seq}`])),
  ...items.flatMap((x) => (x.bl ? [x.bl] : [])),
]

/** 여러 자리의 코멘트를 새 것부터 한 줄로 */
export const commentsOf = (map: CommentMap, bls: (string | null)[]) =>
  [...new Set(bls)].flatMap((bl) => (bl && map.get(bl)) || []).sort((a, b) => b.id - a.id)

/** 쓴 사람 이름과 시각은 서버가 붙인다 */
export async function addComment(client: SupabaseClient, bl: string, body: string): Promise<void> {
  const { error } = await client.from('bl_comments').insert({ bl, body: body.trim() })
  if (error) throw new Error(error.message)
}

/** 본인 것과 관리자만(RLS) */
export async function deleteComment(client: SupabaseClient, id: number): Promise<void> {
  const { error } = await client.from('bl_comments').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export function onCommentChange(client: SupabaseClient, cb: () => void): () => void {
  const channel = client
    .channel(`bl_comments:${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bl_comments' }, () => cb())
    .subscribe()
  return () => { void client.removeChannel(channel) }
}
