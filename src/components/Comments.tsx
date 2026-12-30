import type { User } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { addComment, deleteComment, MAX_COMMENT, type Comment } from '../comments/comments'
import { useComments } from '../comments/useComments'
import { formatStamp } from '../lib/dates'
import { supabase } from '../storage/cloud/supabase'
import { Icon } from './icons'
import { useSheetBack } from './useSheetBack'

/** 카드에 보이는 코멘트 개수. 없으면 아무것도 */
export const CommentCount = ({ n }: { n: number }) => (n > 0 ? <span className="cmt-n" aria-label={`코멘트 ${n}개`}><Icon name="코멘트" />{n}</span> : null)

/** 카드 아래 한 줄: 가장 최근 코멘트와 개수. 카드 전체가 버튼이면 onClick 없이 */
export function CommentLine({ list, onClick }: { list: Comment[]; onClick?: () => void }) {
  if (!list.length) return null
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className="cmt-line" onClick={onClick}>
      <span className="cut"><b>{list[0].author_name}</b> {list[0].body}</span>
      <CommentCount n={list.length} />
    </Tag>
  )
}

/** 한 B/L의 코멘트 쓰기와 목록 */
export function CommentBox({ bl }: { bl: string }) {
  const { comments, failed, reload } = useComments([bl])
  const list = comments.get(bl) ?? []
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
      await reload()
    } catch {
      setMessage(fail)
    }
    setBusy(false)
  }
  const add = () => run(async () => { await addComment(supabase, bl, text); setText('') }, '올리지 못했어요. 인터넷을 확인해 주세요')
  const remove = (c: Comment) => {
    if (window.confirm('이 코멘트를 지울까요?')) void run(() => deleteComment(supabase, c.id), '지우지 못했어요. 인터넷을 확인해 주세요')
  }

  return (
    <section className="cmt">
      <h2>코멘트{list.length > 0 && ` ${list.length}`}</h2>
      <form onSubmit={(e) => { e.preventDefault(); void add() }}>
        <textarea rows={2} maxLength={MAX_COMMENT} aria-label="코멘트" placeholder="이 B/L에 남길 말" value={text} onChange={(e) => setText(e.target.value)} />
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

/** 상세 화면이 없는 RI 카드용 */
export function CommentSheet({ bl, onClose }: { bl: string; onClose: () => void }) {
  const close = useSheetBack(onClose)
  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`${bl} 코멘트`} onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>{bl}</strong>
          <button className="sheet-close" onClick={close} aria-label="닫기">✕</button>
        </header>
        <CommentBox bl={bl} />
      </div>
    </div>
  )
}
