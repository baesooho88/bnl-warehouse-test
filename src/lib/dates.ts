// 날짜는 항상 'YYYY-MM-DD' 문자열로 다룬다. 계산은 UTC로 해서 시간대·서머타임 영향을 받지 않게 한다.
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']
const pad = (n: number) => String(n).padStart(2, '0')
const fromUtc = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const toUtc = (iso: string) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)))

/** 휴대폰 시계 기준 오늘 */
export function todayIso(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function addDays(iso: string, n: number): string {
  const d = toUtc(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return fromUtc(d)
}

/** '2026-11-05' → '11.5' */
export function formatMD(iso: string): string {
  return `${+iso.slice(5, 7)}.${+iso.slice(8, 10)}`
}

/** 서버 시각(ISO) → 휴대폰 시계로 '11.5 14:05' */
export function formatStamp(iso: string): string {
  const d = new Date(iso)
  return `${formatMD(todayIso(d))} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** '2026-11-05' → '11.5 (목)' */
export function formatDay(iso: string): string {
  return `${formatMD(iso)} (${WEEKDAYS[toUtc(iso).getUTCDay()]})`
}

export function daysBetween(from: string, to: string): string[] {
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d)
  return days
}

/** 월요일~일요일 */
export function weekRange(now: Date): { from: string; to: string } {
  const today = todayIso(now)
  const back = (toUtc(today).getUTCDay() + 6) % 7
  const from = addDays(today, -back)
  return { from, to: addDays(from, 6) }
}

export function monthRange(now: Date): { from: string; to: string } {
  const from = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`
  const lastDay = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0)).getUTCDate()
  return { from, to: `${from.slice(0, 8)}${pad(lastDay)}` }
}

/** 토·일 */
export const isWeekend = (iso: string) => [0, 6].includes(toUtc(iso).getUTCDay())

/** 입출고·RI 하루 넘기기: 주말은 기본적으로 건너뛰고, 그 주말에 자료가 있을 때만 멈춘다 */
export async function stepWorkday(iso: string, dir: 1 | -1, hasData: (d: string) => Promise<boolean>): Promise<string> {
  let d = addDays(iso, dir)
  while (isWeekend(d) && !(await hasData(d))) d = addDays(d, dir)
  return d
}

/** 보려고 고른 날짜를 고른 날과 함께 적어 둔다('날짜|고른 날') */
export const pickedDate = (date: string, today: string) => `${date}|${today}`
/** 적어 둔 날짜를 계속 보여 줄지. 지난 날짜는 그대로 두고, 그날의 '오늘'을 고른 것이면 다음 날에는 새 오늘을 따라간다(null) */
export function keptDate(picked: string | null, today: string): string | null {
  const [date, on] = picked?.split('|') ?? []
  return date && (date !== on || on === today) ? date : null
}
