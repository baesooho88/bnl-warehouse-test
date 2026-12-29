import { keptDate, pickedDate, todayIso } from './dates'

/** 화면에서 고른 날짜 기억. 자료를 다시 받거나 새로고침해도 그대로, 앱을 완전히 닫았다 열면 지워진다 */
const dayMemory = (key: string) => ({
  keep: (d: string) => sessionStorage.setItem(key, pickedDate(d, todayIso(new Date()))),
  kept: () => keptDate(sessionStorage.getItem(key), todayIso(new Date())),
  clear: () => sessionStorage.removeItem(key),
})
export const ioDay = dayMemory('io-date')
export const riDay = dayMemory('ri-date')
