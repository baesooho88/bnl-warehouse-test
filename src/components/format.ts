export const num = (n: number | null) => (n === null ? '-' : n.toLocaleString('ko-KR'))
export const kg = (n: number | null) => (n === null ? '중량 -' : `${n.toLocaleString('ko-KR')}kg`)
export const dec1 = (n: number) => n.toLocaleString('ko-KR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
export const tons = (kgSum: number) => `${dec1(kgSum / 1000)}T`
export const cbmText = (n: number) => `${dec1(n)} CBM`
