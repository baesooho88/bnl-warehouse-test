import fs from 'node:fs'
import path from 'node:path'
import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { roleOf } from '../src/auth/auth'
import { saveRi } from '../src/inspection/ri'
import { saveStock } from '../src/stock/stock'
import { createSupabaseRemote } from '../src/storage/cloud/remote'
import type { Connection } from './run'
import { writeWhole } from './state'

export type Crypto = { protect(s: string): string; unprotect(s: string): string }

/** 로그인 상태(비밀번호 아님)를 암호화한 파일 하나에 둔다 */
export function fileStorage(file: string, crypto: Crypto) {
  const read = (): Record<string, string> => {
    try { return JSON.parse(crypto.unprotect(fs.readFileSync(file, 'utf8'))) } catch { return {} } // 없거나 풀 수 없으면 로그인 안 된 것
  }
  const write = (all: Record<string, string>) => writeWhole(file, crypto.protect(JSON.stringify(all)))
  return {
    getItem: (k: string): string | null => read()[k] ?? null,
    setItem: (k: string, v: string) => write({ ...read(), [k]: v }),
    removeItem: (k: string) => { const all = read(); if (k in all) { delete all[k]; write(all) } },
  }
}

export function openClient(dir: string, crypto: Crypto): SupabaseClient {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !key) throw new Error('.env.local의 공개 설정 값 없이 빌드됐어요. 값을 채우고 다시 설치해 주세요')
  return createClient(url, key, {
    auth: { storage: fileStorage(path.join(dir, 'session.dat'), crypto), persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

/** 관리자 세션이 없으면 'login'. 인터넷 문제는 던진다(다시 로그인할 일이 아니다). */
export async function connect(client: SupabaseClient): Promise<Connection | 'login'> {
  const { data, error } = await client.auth.getSession()
  if (error && isAuthRetryableFetchError(error)) throw error
  if (error || roleOf(data.session) !== 'admin') return 'login'
  return {
    remote: createSupabaseRemote(client),
    saveRi: (date, items) => saveRi(client, date, items),
    saveStock: (date, items) => saveStock(client, date, items),
  }
}
