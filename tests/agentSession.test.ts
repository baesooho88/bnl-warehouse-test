import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AuthApiError, AuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'vitest'
import { connect, fileStorage } from '../agent/session'

const flip = (s: string) => [...s].reverse().join('')
const crypto = { protect: flip, unprotect: flip }
const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-session-')), 'session.dat')

test('로그인 상태는 암호화해 저장하고 그대로 읽는다', () => {
  const p = file()
  const s = fileStorage(p, crypto)
  expect(s.getItem('k')).toBeNull()
  s.setItem('k', 'token-1')
  expect(s.getItem('k')).toBe('token-1')
  expect(fs.readFileSync(p, 'utf8')).not.toContain('token-1')
  s.removeItem('k')
  expect(s.getItem('k')).toBeNull()
})

test('풀 수 없는 파일은 로그인 안 된 것으로 본다', () => {
  const p = file()
  fs.writeFileSync(p, 'x')
  expect(fileStorage(p, { protect: flip, unprotect: () => { throw Object.assign(new Error('다른 계정'), { status: 1 }) } }).getItem('k')).toBeNull()
  expect(fileStorage(p, crypto).getItem('k')).toBeNull()
})

test('암호를 푸는 프로그램이 잠깐 실패하면 로그아웃으로 보지 않는다', () => {
  const p = file()
  fileStorage(p, crypto).setItem('k', 'v')
  expect(() => fileStorage(p, { protect: flip, unprotect: () => { throw Object.assign(new Error('시간 초과'), { status: null }) } })).toThrow('시간 초과')
})

test('한 번 읽은 로그인 상태는 다시 풀지 않는다', () => {
  const p = file()
  fileStorage(p, crypto).setItem('k', 'v')
  let n = 0
  const s = fileStorage(p, { protect: flip, unprotect: (x) => { n++; return flip(x) } })
  s.getItem('k'); s.getItem('k'); s.setItem('k', 'w')
  expect([s.getItem('k'), n]).toEqual(['w', 1])
})

const client = (session: unknown, error: unknown = null) => ({ auth: { getSession: async () => ({ data: { session }, error }) } }) as unknown as SupabaseClient
const as = (role: string) => ({ access_token: 'T', user: { app_metadata: { role } } })

test('관리자 세션만 연결한다', async () => {
  const tokens: string[] = []
  const open = (t: string) => { tokens.push(t); return client(null) }
  expect(await connect(client(null), open)).toBe('login')
  expect(await connect(client(as('staff')), open)).toBe('login')
  expect(await connect(client(null, new AuthApiError('만료', 400, 'refresh_token_not_found')), open)).toBe('login')
  expect(await connect(client(as('admin')), open)).toMatchObject({ remote: expect.any(Object) })
  expect(tokens).toEqual(['T'])
})

test('인터넷 문제는 로그인 문제로 보지 않는다', async () => {
  await expect(connect(client(null, new AuthRetryableFetchError('fetch failed', 0)), () => client(null))).rejects.toThrow('fetch failed')
})
