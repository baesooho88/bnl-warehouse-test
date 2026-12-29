import type { ReactNode } from 'react'
import type { Vehicle } from '../lib/outboundGroups'

// 옆에서 본 차(앞이 왼쪽)를 이모티콘처럼 그린다. 큰 차일수록 길고 바퀴가 많다. 짐칸 색은 차종 색(--truck)

/** 짐칸: 위는 밝게, 아래는 어둡게, 세로 골 */
const Box = ({ x, y, w }: { x: number; y: number; w: number }) => {
  const h = 38 - y
  const ribs = Math.round(w / 13)
  return (
    <>
      <rect className="tone" x={x} y={y} width={w} height={h} rx="3" />
      <rect x={x} y={y + h - 7} width={w} height="7" rx="3" fill="#000" opacity=".16" />
      <path d={Array.from({ length: ribs - 1 }, (_, i) => `M${x + ((i + 1) * w) / ribs} ${y + 6}v${h - 14}`).join('')} stroke="#000" strokeWidth="1.6" strokeLinecap="round" opacity=".2" />
      <rect x={x + 2.5} y={y + 1.8} width={w - 5} height="3" rx="1.5" fill="#fff" opacity=".5" />
      <rect x={x + w - 3} y="30" width="3" height="5" rx="1" fill="#ff5a4d" />
    </>
  )
}
const Frame = ({ x, w }: { x: number; w: number }) => <rect x={x} y="37" width={w} height="4.5" rx="1.5" fill="#3a4553" />

const SHAPES: Record<Vehicle['tone'], { load: ReactNode; wheels: number[]; length: number }> = {
  t0: { load: <><Frame x={26} w={48} /><Box x={30} y={8} w={44} /></>, wheels: [15, 61], length: 76 },
  t1: { // 낮은 짐칸에 상자
    load: <><Frame x={26} w={38} /><rect x="38" y="14" width="17" height="14" rx="1.5" fill="#d9a066" /><path d="M46.5 14v14" stroke="#b47a3f" strokeWidth="3" /><rect className="tone" x="30" y="25" width="34" height="13" rx="2" /><rect x="32" y="26.5" width="30" height="2.4" rx="1.2" fill="#fff" opacity=".5" /></>,
    wheels: [15, 52], length: 66,
  },
  t5: { load: <><Frame x={26} w={44} /><Box x={30} y={10} w={40} /></>, wheels: [15, 57], length: 72 },
  t8: { load: <><Frame x={26} w={56} /><Box x={30} y={7} w={52} /></>, wheels: [15, 68], length: 84 },
  t11: { load: <><Frame x={26} w={69} /><Box x={30} y={4} w={65} /></>, wheels: [15, 66, 82], length: 97 },
  t25: { load: <><Frame x={26} w={88} /><Box x={30} y={3} w={84} /></>, wheels: [13, 29, 85, 101], length: 116 },
  ttr: { load: <><Frame x={26} w={90} /><Box x={37} y={3} w={79} /></>, wheels: [13, 30, 73, 88, 103], length: 118 }, // 머리와 떨어진 컨테이너
  tlb: { // 바닥이 낮은 차에 기계
    load: <><path className="tone" d="M27 27h15q2 0 2.8 1.8L48 36h24l3-5q1-2 3-2h38v6H80l-3 5q-1 2-3 2H46q-2 0-2.8-1.8L40 34H27z" /><rect x="50" y="13" width="21" height="23" rx="2.5" fill="#f5b83d" /><rect x="53" y="16.5" width="9" height="8" rx="1.5" fill="#fff" opacity=".65" /><path d="M65.5 18v14M53 28.5h9" stroke="#a86e0c" strokeWidth="2" strokeLinecap="round" /></>,
    wheels: [13, 30, 80, 94, 108], length: 118,
  },
}

export function TruckIcon({ tone }: { tone: Vehicle['tone'] }) {
  const { load, wheels, length } = SHAPES[tone]
  return (
    <svg className={`truck-icon ${tone}`} viewBox={`${(length - 118) / 2} 0 118 52`} aria-hidden>
      <ellipse cx={length / 2} cy="49.8" rx={length / 2 - 3} ry="2.2" fill="#000" opacity=".16" />
      {load}
      <path d="M2.5 40V25.5q0-2 .8-3.7l4.4-9.6Q9 9 12.2 9H25q3 0 3 3v28z" fill="#fff" stroke="#8b98a8" strokeWidth="1.2" />
      <path d="M3 31h25v9H3z" fill="#d5dde7" />
      <path d="M7.2 23.5 11 14.6q.7-1.6 2.4-1.6H22q1.5 0 1.5 1.5v9z" fill="#4db5f5" />
      <path d="m11.6 23.5 4.5-10.5h3.4L15 23.5z" fill="#fff" opacity=".55" />
      <path d="M18.5 27.5h4" stroke="#8b98a8" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="2.2" y="29.5" width="4.6" height="4.6" rx="1.6" fill="#ffc93c" />
      <rect x="1" y="37" width="27" height="4.5" rx="2" fill="#3a4553" />
      {wheels.map((x) => <g key={x}><circle cx={x} cy="42.5" r="7.2" fill="#1f2833" /><circle cx={x} cy="42.5" r="3.6" fill="#d3dbe4" /><circle cx={x} cy="42.5" r="1.3" fill="#667385" /></g>)}
    </svg>
  )
}
