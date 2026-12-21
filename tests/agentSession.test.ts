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
  expect(fileStorage(p, { protect: flip, unprotect: () => { throw new Error('다른 계정') } }).getItem('k')).toBeNull()
  expect(fileStorage(p, crypto).getItem('k')).toBeNull()
})

const client = (session: unknown, error: unknown = null) => ({ auth: { getSession: async () => ({ data: { session }, error }) } }) as unknown as SupabaseClient
const as = (role: string) => ({ user: { app_metadata: { role } } })

test('관리자 세션만 연결한다', async () => {
  expect(await connect(client(null))).toBe('login')
  expect(await connect(client(as('staff')))).toBe('login')
  expect(await connect(client(null, new AuthApiError('만료', 400, 'refresh_token_not_found')))).toBe('login')
  expect(await connect(client(as('admin')))).toMatchObject({ remote: expect.any(Object) })
})

test('인터넷 문제는 로그인 문제로 보지 않는다', async () => {
  await expect(connect(client(null, new AuthRetryableFetchError('fetch failed', 0)))).rejects.toThrow('fetch failed')
})
