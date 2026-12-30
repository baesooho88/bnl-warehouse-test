import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../storage/cloud/supabase'
import { fetchComments, onCommentChange, type CommentMap } from './comments'

/** 이 기기에서 쓰거나 지웠을 때: 실시간이 끊겨 있어도 뒤에 있는 카드까지 모두 다시 읽는다 */
export const COMMENTS_CHANGED = 'comments-changed'

/** 보이는 B/L들의 코멘트. 서버에서 읽고, 누가 쓰거나 지우면 실시간으로 다시 읽는다. 읽지 못하면 마지막에 읽은 것을 두고 failed가 true. */
export function useComments(bls: (string | null)[]) {
  const key = JSON.stringify([...new Set(bls.filter(Boolean))].sort())
  const [comments, setComments] = useState<CommentMap>(new Map())
  const [failed, setFailed] = useState(false)
  const latest = useRef(0) // 늦게 온 옛 응답이 새 것을 덮지 않게
  const reload = useCallback(async () => {
    const seq = ++latest.current
    try {
      const m = await fetchComments(supabase, JSON.parse(key) as string[])
      if (seq === latest.current) { setComments(m); setFailed(false) }
    } catch {
      if (seq === latest.current) setFailed(true)
    }
  }, [key])
  useEffect(() => {
    void reload()
    // 인터넷이 돌아오거나 앱으로 돌아오면 다시 읽는다(그동안 놓친 변경은 실시간으로 다시 오지 않는다)
    const again = () => { if (document.visibilityState === 'visible') void reload() }
    window.addEventListener('online', again)
    window.addEventListener(COMMENTS_CHANGED, again)
    document.addEventListener('visibilitychange', again)
    const off = key === '[]' ? undefined : onCommentChange(supabase, () => void reload())
    return () => {
      latest.current++
      window.removeEventListener('online', again)
      window.removeEventListener(COMMENTS_CHANGED, again)
      document.removeEventListener('visibilitychange', again)
      off?.()
    }
  }, [key, reload])
  return { comments, failed }
}
