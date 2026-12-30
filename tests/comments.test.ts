import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'vitest'
import { addComment, commentsOf, fetchComments, outKeys, type Comment } from '../src/comments/comments'
import type { Outbound } from '../src/domain/types'
import { formatStamp } from '../src/lib/dates'

const c = (id: number, bl: string): Comment => ({ id, bl, body: `글${id}`, author: 'u', author_name: '테스트A', created_at: '2026-12-30T05:00:00Z' })

test('fetchComments: B/L마다 새 것부터, 볼 B/L이 없으면 읽지 않는다', async () => {
  const client = { from: () => ({ select: () => ({ in: () => ({ order: async () => ({ data: [c(3, 'B1'), c(2, 'B2'), c(1, 'B1')], error: null }) }) }) }) } as unknown as SupabaseClient
  const m = await fetchComments(client, ['B1', 'B2'])
  expect(m.get('B1')!.map((x) => x.id)).toEqual([3, 1])
  expect(await fetchComments({} as SupabaseClient, [])).toEqual(new Map())
})
test('commentsOf: 여러 B/L을 합쳐 새 것부터, 같은 B/L과 빈 B/L은 한 번만·건너뜀', () => {
  const m = new Map([['B1', [c(3, 'B1'), c(1, 'B1')]], ['B2', [c(2, 'B2')]]])
  expect(commentsOf(m, ['B2', 'B1', 'B1', null, 'B9']).map((x) => x.id)).toEqual([3, 2, 1])
})
test('outKeys: 새 코멘트는 그 날짜의 첫 출고번호에, 번호가 없으면 B/L에 붙는다', () => {
  const x = (seq: number | null, bl: string | null) => ({ baseDate: '2026-12-30', seq, bl }) as Outbound
  expect(outKeys([x(null, 'B0'), x(7, 'B1'), x(8, null)])).toEqual(['OUT|2026-12-30|7', 'OUT|2026-12-30|8', 'B0', 'B1'])
  expect(outKeys([x(null, 'B0')])).toEqual(['B0'])
  expect(outKeys([x(null, null)])).toEqual([])
})
test('addComment: B/L과 글만 보낸다(이름은 서버가), 실패하면 던진다', async () => {
  const sent: unknown[] = []
  const client = (error: unknown) => ({ from: () => ({ insert: async (r: unknown) => { sent.push(r); return { error } } }) }) as unknown as SupabaseClient
  await addComment(client(null), 'B1', ' 확인 필요 \n')
  expect(sent).toEqual([{ bl: 'B1', body: '확인 필요' }])
  await expect(addComment(client({ message: 'x' }), 'B1', '글')).rejects.toThrow('x')
})
test('formatStamp: 월.일 시:분', () => {
  expect(formatStamp(new Date(2026, 11, 3, 9, 5).toISOString())).toBe('12.3 09:05')
})
