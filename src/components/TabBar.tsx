import { Icon } from './icons'
import { SlidePill } from './motion'

export type Tab = '입출고' | 'RI' | '검색' | '통계' | '달력' | '올리기' | '직원'

export function TabBar({ tabs, tab, onChange }: { tabs: Tab[]; tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="tabbar">
      <img className="tabbar-brand" src={`${import.meta.env.BASE_URL}logo.png`} alt="" width={514} height={192} />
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
