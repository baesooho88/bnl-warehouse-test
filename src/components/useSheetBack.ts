import { useEffect, useRef } from 'react'

/** 휴대폰 뒤로가기 버튼으로 팝업만 닫는다. 돌려주는 함수를 닫기 버튼에 쓴다 */
export function useSheetBack(onClose: () => void): () => void {
  useEffect(() => {
    if (!history.state?.sheet) history.pushState({ sheet: true }, '')
    const onPop = () => onClose()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [onClose])
  const closing = useRef(false)
  return () => {
    if (closing.current) return
    closing.current = true
    history.back()
  }
}
