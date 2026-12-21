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

/** 로그인 상태(비밀번호 아님)를 암호화한 파일 하나에 둔다. 한 번만 풀고 기억한다. */
export function fileStorage(file: string, crypto: Crypto) {
  let all: Record<string, string> = {} // 없거나 풀 수 없는 파일이면 로그인 안 된 것
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8')
    try { all = JSON.parse(crypto.unprotect(text)) } catch (e) {
      // 종료 코드 없이 실패(시간 초과, 실행 못 함)하면 로그아웃이 아니다. 다음 실행에 다시 푼다.
      if ((e as { status?: number | null }).status === null) throw e
    }
  }
  const write = () => writeWhole(file, crypto.protect(JSON.stringify(all)))
  return {
    getItem: (k: string): string | null => all[k] ?? null,
    setItem: (k: string, v: string) => { all[k] = v; write() },
    removeItem: (k: string) => { if (k in all) { delete all[k]; write() } },
  }
}

function config() {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !key) throw new Error('.env.local의 공개 설정 값 없이 빌드됐어요. 값을 채우고 다시 설치해 주세요')
  return [url, key] as const
}

export function openClient(dir: string, crypto: Crypto): SupabaseClient {
  return createClient(...config(), {
    auth: { storage: fileStorage(path.join(dir, 'session.dat'), crypto), persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

/**
 * 자료를 읽고 쓰는 클라이언트는 로그인 토큰을 고정한다. 일반 클라이언트는 도중에 토큰 갱신이 실패하면
 * 로그인 안 한 상태로 요청하는데, 그러면 오류 대신 빈 출고를 받아 저장된 배차가 지워질 수 있다.
 */
export const openData = (token: string) => createClient(...config(), { accessToken: async () => token })

/** 관리자 세션이 없으면 'login'. 인터넷 문제는 던진다(다시 로그인할 일이 아니다). */
export async function connect(client: SupabaseClient, open = openData): Promise<Connection | 'login'> {
  const { data, error } = await client.auth.getSession()
  if (error && isAuthRetryableFetchError(error)) throw error
  if (error || !data.session || roleOf(data.session) !== 'admin') return 'login'
  const db: SupabaseClient = open(data.session.access_token)
  return {
    db,
    remote: createSupabaseRemote(db),
    saveRi: (date, items) => saveRi(db, date, items),
    saveStock: (date, items) => saveStock(db, date, items),
  }
}
