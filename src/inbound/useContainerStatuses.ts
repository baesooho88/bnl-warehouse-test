import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../storage/cloud/supabase'
import { fetchStatuses, onStatusChange, setStatus, statusKey, type ContainerStatus } from './containerStatus'

/** 보이는 B/L들의 컨테이너 상태. 서버에서 읽고, 바뀌면 실시간으로 다시 읽는다. 오프라인·실패면 빈 표(=입고예정)이고 ready가 false: 이때 바꾸면 반입된 것을 되돌릴 수 있어 막는다. */
export function useContainerStatuses(bls: string[]) {
  const key = [...new Set(bls)].sort().join(',')
  const [statuses, setStatuses] = useState<Map<string, ContainerStatus>>(new Map())
  const [readyKey, setReadyKey] = useState<string | null>(null)
  const latest = useRef(0) // 늦게 온 옛 응답이 방금 바꾼 상태를 덮지 않게
  const load = useCallback(() => {
    const seq = ++latest.current
    fetchStatuses(supabase, key ? key.split(',') : []).then((m) => { if (seq === latest.current) { setStatuses(m); setReadyKey(key) } }).catch(() => {})
    return () => { latest.current++ }
  }, [key])
  useEffect(load, [load])
  // 인터넷이 돌아오거나 앱으로 돌아오면 다시 읽는다(그동안 놓친 변경은 실시간으로 다시 오지 않는다)
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') load() }
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => { window.removeEventListener('online', again); document.removeEventListener('visibilitychange', again) }
  }, [load])
  useEffect(() => (key ? onStatusChange(supabase, () => void load()) : undefined), [key, load])
  const change = useCallback(async (bls: string[], nos: string[], status: ContainerStatus) => {
    await setStatus(supabase, bls, nos, status)
    setStatuses((m) => new Map([...m, ...bls.flatMap((bl) => nos.map((no) => [statusKey(bl, no), status] as const))]))
    load()
  }, [load])
  return { statuses, ready: readyKey === key, change }
}
