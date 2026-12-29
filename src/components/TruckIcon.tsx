import type { Vehicle } from '../lib/outboundGroups'

// 옆에서 본 차(앞이 왼쪽). 모두 같은 축척이라 큰 차일수록 길고 바퀴가 많다. 짐칸 모양, 바퀴 자리, 차 길이
const box = (y: number, w: number) => `M12.5 ${y}h${w}v${19 - y}h-${w}z`
const SHAPES: Record<Vehicle['tone'], { load: string; wheels: number[]; length: number }> = {
  t0: { load: box(4, 25), wheels: [6, 31], length: 38 },
  t1: { load: box(12, 17), wheels: [6, 24], length: 30 }, // 낮은 짐칸
  t5: { load: box(5, 23), wheels: [6, 29], length: 36 },
  t8: { load: box(3, 31), wheels: [6, 36], length: 44 },
  t11: { load: box(2, 40), wheels: [6, 38, 46], length: 53 },
  t25: { load: box(2, 50), wheels: [6, 14, 47, 55], length: 63 },
  ttr: { load: 'M17 1h46v14h-46zM11 16.5h52v2.5h-52z', wheels: [6, 14, 44, 51.5, 59], length: 63 }, // 머리와 떨어진 컨테이너
  tlb: { load: 'M12 12h11v7h19v-3h21v3h-18v3h-25v-6h-8z', wheels: [6, 14, 46.5, 53.5, 60.5], length: 64 }, // 바닥이 낮은 평판
}

export function TruckIcon({ tone }: { tone: Vehicle['tone'] }) {
  const { load, wheels, length } = SHAPES[tone]
  return (
    <svg className="truck-icon" viewBox={`${(length - 65) / 2} 0 65 27`} aria-hidden>
      <path fillRule="evenodd" d="M1 19V11L4 5H11V19zM3.4 11H9V7H5.2z" />
      <path d={load} />
      {wheels.map((x) => <circle key={x} cx={x} cy="23.4" r="3.2" />)}
    </svg>
  )
}
