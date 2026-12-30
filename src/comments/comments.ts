import type { SupabaseClient } from '@supabase/supabase-js'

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

/** 여러 B/L의 코멘트를 새 것부터 한 줄로 */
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
