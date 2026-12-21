import { Icon } from './icons'
import { SlidePill } from './motion'

export type Tab = '입출고' | 'RI' | '검색' | '통계' | '달력' | '올리기' | '직원'

export function TabBar({ tabs, tab, onChange }: { tabs: Tab[]; tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="tabbar">
      <div className="tabbar-brand" aria-hidden>부산신항로지텍</div>
      <SlidePill />
      {tabs.map((t) => (
        <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => onChange(t)}>
          <Icon name={t} />
          <span>{t}</span>
        </button>
      ))}
    </nav>
  )
}
