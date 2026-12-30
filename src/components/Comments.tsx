import type { User } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { addComment, commentsOf, deleteComment, MAX_COMMENT, type Comment, type Talk } from '../comments/comments'
import { COMMENTS_CHANGED, useComments } from '../comments/useComments'
import { formatStamp } from '../lib/dates'
import { supabase } from '../storage/cloud/supabase'
import { useSheetBack } from './useSheetBack'

const SHOWN = 3

/** 카드에 보이는 "이름 : 코멘트", 새 것부터 세 개까지. 없으면 자리도 없다. 이미 버튼인 카드 안에서는 onClick 없이 쓴다 */
export function CommentLines({ list, onClick }: { list: Comment[]; onClick?: () => void }) {
  if (!list.length) return null
  const body = (
    <>
      {list.slice(0, SHOWN).map((c) => <span key={c.id} className="cmt-one"><b>{c.author_name}</b> : {c.body}</span>)}
      {list.length > SHOWN && <span className="muted">외 {list.length - SHOWN}개</span>}
    </>
  )
  return onClick ? <button className="cmt-line" onClick={onClick}>{body}</button> : <span className="cmt-line">{body}</span>
}

/** 한 카드의 코멘트 쓰기와 목록. 새 코멘트는 keys의 맨 앞에 붙는다 */
export function CommentBox({ keys, autoFocus }: { keys: string[]; autoFocus?: boolean }) {
  const { comments, failed } = useComments(keys)
  const list = commentsOf(comments, keys)
  const [user, setUser] = useState<User | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null)) }, [])

  async function run(work: () => Promise<void>, fail: string) {
    setBusy(true)
    setMessage('')
    try {
      await work()
      window.dispatchEvent(new Event(COMMENTS_CHANGED))
    } catch {
      setMessage(fail)
    }
    setBusy(false)
  }
  const add = () => run(async () => { await addComment(supabase, keys[0], text); setText('') }, '올리지 못했어요. 인터넷을 확인해 주세요')
  const remove = (c: Comment) => {
    if (window.confirm('이 코멘트를 지울까요?')) void run(() => deleteComment(supabase, c.id), '지우지 못했어요. 인터넷을 확인해 주세요')
  }

  return (
    <section className="cmt">
      <h2>코멘트{list.length > 0 && ` ${list.length}`}</h2>
      <form onSubmit={(e) => { e.preventDefault(); void add() }}>
        <textarea rows={2} autoFocus={autoFocus} maxLength={MAX_COMMENT} aria-label="코멘트" placeholder="남길 말" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn primary" disabled={busy || !text.trim()}>올리기</button>
      </form>
      {message && <p className="sheet-msg" role="alert">{message}</p>}
      {failed && <p className="hint">코멘트를 불러오지 못했어요. 인터넷을 확인해 주세요</p>}
      <ul>
        {list.map((c) => (
          <li key={c.id}>
            <span className="cmt-top">
              <b>{c.author_name}</b><span className="muted">{formatStamp(c.created_at)}</span>
              {user && (c.author === user.id || user.app_metadata.role === 'admin') && <button className="link" disabled={busy} onClick={() => remove(c)}>지우기</button>}
            </span>
            <span className="cmt-body">{c.body}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** 상세 화면이 없는 카드(RI, 입고 묶음)의 코멘트 창 */
export function CommentSheet({ talk, onClose }: { talk: Talk; onClose: () => void }) {
  const close = useSheetBack(onClose)
  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`${talk.title} 코멘트`} onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>{talk.title}</strong>
          <button className="sheet-close" onClick={close} aria-label="닫기">✕</button>
        </header>
        <CommentBox keys={talk.keys} autoFocus />
      </div>
    </div>
  )
}
