import type { CSSProperties } from 'react'

export function Spark({ className = '', style }: { className?: string, style?: CSSProperties }) {
  return <svg className={className} style={style} viewBox="0 0 40 40" fill="none" aria-hidden="true"><path d="M20 1c2.8 13.7 5.3 16.2 19 19-13.7 2.8-16.2 5.3-19 19C17.2 25.3 14.7 22.8 1 20 14.7 17.2 17.2 14.7 20 1Z" fill="currentColor"/></svg>
}

export function BrandMark() {
  return <svg viewBox="0 0 45 46" aria-hidden="true" className="brand-mark"><g stroke="#24153d" strokeWidth="2.1" strokeLinejoin="round"><path d="m6 11 26-5 6 31-27 6z" fill="#b0a0f4"/><path d="m11 8 27 2-2 30-28-2z" fill="#dafa77"/><path d="M24 13c1 6 3 9 9 10-6 1-9 4-10 10-1-6-3-9-9-10 6-1 9-4 10-10Z" fill="#4c389a"/></g></svg>
}

/** The two characters are original flat-ink illustrations, drawn for the landing page. */
export function StarPal() {
 const shape = 'M63 74 77 23Q80 13 87 21l26 35 43-4q11-1 6 9l-24 36 21 37q5 10-6 9l-43-7-28 32q-7 7-10-3l-9-41-39-14q-10-4-2-11Z'
 return <svg viewBox="0 0 208 235" fill="none" aria-hidden="true">
   <g stroke="#251f3f" strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round">
     <g transform="rotate(-13 96 100)">
       <path d="M78 151q3 22-3 39m39-53q7 18 23 28" strokeWidth="5"/>
       <path d="M73 185q-17-7-29 2-7 6 2 10 14 6 30 1 7-3 4-11Z" fill="#faf6e8"/>
       <path d="M133 159q-1-11 8-16 7-4 12 7 6 11 2 21-4 8-14 1l-9-8Z" fill="#faf6e8"/>
       <path d="M44 193q16 8 35-1m65-48q10 9 9 24" strokeWidth="2"/>
       <path d="M48 111q-21 6-26-13" strokeWidth="4"/>
       <path d="M25 101q-13 1-15-8-1-5 5-2-6-9-2-11 3-3 9 7 2-8 6-5 5 6-3 19Z" fill="#fffaf1"/>
       <path d={shape} transform="translate(4 7)" fill="#edaa36"/>
       <path d={shape} fill="#ffde69"/>
       <path d="m71 73 10-39" stroke="#fff4ad" strokeWidth="5"/>
       <ellipse cx="83" cy="88" rx="4.5" ry="10" fill="#251f3f"/><ellipse cx="109" cy="84" rx="4.5" ry="10" fill="#251f3f"/>
       <path d="M82 102q14 12 31-5-2 16-15 16-9 0-16-11Z" fill="#251f3f"/>
       <path d="M94 110q6-8 14-6-4 8-14 6Z" stroke="none" fill="#fa8d9a"/>
       <path d="m70 98-5 5m10-2-4 5m49-15 4-6m1 9 4-5" stroke="#e98e62" strokeWidth="2.6"/>
       <path d="M146 99q16 1 23-12" strokeWidth="4"/>
       <path d="M165 90q-7-6-5-13 3-5 6 1 1-12 5-11 5 2 1 13 9-6 11-2 2 7-11 14Z" fill="#fffaf1"/>
     </g>
     <path d="M18 155q5 9 12 12m-18-3 8 9" stroke="#bc9fff" strokeWidth="3"/>
   </g>
 </svg>
}

export function CardStack() {
 return <svg viewBox="0 0 205 203" fill="none" aria-hidden="true">
   <g stroke="#2d2144" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
     <g transform="rotate(15 102 100)">
       <rect x="38" y="54" width="118" height="119" rx="10" fill="#9d83df" transform="rotate(-14 97 111)"/>
       <rect x="49" y="47" width="118" height="119" rx="10" fill="#ffadac" transform="rotate(-6 108 107)"/>
       <rect x="60" y="38" width="118" height="119" rx="10" fill="#6dbdb0"/>
       <rect x="58" y="33" width="118" height="119" rx="10" fill="#a1edcf"/>
       <path d="M69 47h25m-25 6h14" strokeWidth="2.5"/>
       <path d="M116 61q1 24 24 29-21 6-24 26-4-22-24-26 20-6 24-29Z" fill="#fffcce"/>
       <path d="M75 131h44m-44 6h27" stroke="#539b8d" strokeWidth="2.5"/>
       <path d="m156 119 2 6 6 2-6 2-2 6-2-6-7-2 7-2Z" fill="#fff8d4"/>
     </g>
     <path d="m146 18 4-12m6 17 9-10m-4 18 12-4" stroke="#e4d3ff"/>
   </g>
 </svg>
}

export function Sprout() {
 return <svg viewBox="0 0 136 106" className="sprout" fill="none" aria-hidden="true">
   <g stroke="#354a3b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
     <path d="M66 92q-1-26 10-51m-9 34Q61 56 43 45"/>
     <path d="M73 57Q62 23 114 12q-2 41-41 45Z" fill="#b2d8a7"/>
     <path d="M64 70Q34 76 20 42q35-2 44 28Z" fill="#cfe5a9"/>
     <path d="M72 58q15-22 36-39M65 71Q46 51 25 45m63-10 0-8m6 1 1-6m-11 20 13-3M44 55l-5-8m12 14-10-1"/>
     <path d="M49 92q16-4 33 0m-28 4 21-1"/>
   </g>
 </svg>
}
