import { useLayoutEffect, useRef, type ReactNode } from 'react'

// 움직임 부품(모양·시간은 styles.css의 '움직임' 블록). '동작 줄이기'를 켠 기기에서는 모두 바로 바뀐다.

/** 접고 펼치기: 높이가 부드럽게 바뀐다. 접힌 내용은 눌리지도 읽히지도 않는다. */
export function Expand({ open, children }: { open: boolean; children: ReactNode }) {
  return <div className={`expand${open ? ' open' : ''}`} inert={!open}><div>{children}</div></div>
}

/** 계기판처럼 굴러가는 숫자. 자리는 오른쪽(1의 자리)부터 세어 자릿수가 바뀌어도 같은 칸이 구른다. */
export function Odometer({ value }: { value: number }) {
  const digits = [...String(value)]
  return (
    <span className="odo" role="img" aria-label={String(value)}>
      {digits.map((d, i) => {
        const place = digits.length - 1 - i
        return <span key={place} className="odo-col" style={{ '--d': d, '--place': place } as React.CSSProperties} />
      })}
    </span>
  )
}

/** 같은 부모 안의 고른 버튼(aria-current·aria-pressed)을 따라다니는 표시. 가는 쪽 끝이 먼저, 반대쪽 끝이 늦게 따라온다. */
export function SlidePill() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const box = el.parentElement!
    const on = box.querySelector<HTMLElement>(':scope > [aria-current=page], :scope > [aria-pressed=true]')
    if (!on) return
    const place = () => {
      const left = on.offsetLeft, top = on.offsetTop
      const next = [top, box.clientWidth - left - on.offsetWidth, box.clientHeight - top - on.offsetHeight, left].map((n) => `${n}px`).join(' ')
      if (el.style.inset === next) return
      el.dataset.dir = left > el.offsetLeft || top > el.offsetTop ? 'fwd' : 'back'
      el.style.inset = next
    }
    place()
    const ro = new ResizeObserver(place) // 화면 크기·글꼴이 바뀌어도 맞게
    ro.observe(box)
    ro.observe(on)
    return () => ro.disconnect()
  })
  return <span ref={ref} className="pill" aria-hidden />
}

export type MorphState = 'idle' | 'busy' | 'ok'

/** 저장 버튼 속: 글자 → 도는 원 → 체크와 완료. 버튼에는 className 'morph'와 data-state를 준다. */
export function MorphFace({ state, label }: { state: MorphState; label: string }) {
  if (state === 'busy') return <span key="busy" className="m-spin" role="img" aria-label="처리 중" />
  if (state === 'ok') return <span key="ok" className="m-face"><svg className="m-check" viewBox="0 0 16 16" aria-hidden><path d="M3 8.5l3.5 3.5L13 4.5" pathLength={1} /></svg>완료</span>
  return <span key="idle" className="m-face">{label}</span>
}
