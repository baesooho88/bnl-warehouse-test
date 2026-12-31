/** 출하요청서 '입고 검수 일자' 칸에 적힌 말 그대로. 노란색은 '대기'만(지금 확인할 것) */
export function InspectBadge({ text, count }: { text: string | null; count?: number }) {
  return text && <span className={`badge${text.includes('대기') ? ' inspect' : ' sheet-note'}`} title={text}>{text}{count && ` ${count}`}</span>
}
