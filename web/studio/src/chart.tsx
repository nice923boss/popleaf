/** Visits of the last 30 days. */
import { useState } from 'react'
import type { DayCount } from '../../shared/types/api.ts'
import { count } from '../../shared/format.ts'

const EVENTS: [string, string][] = [['open', '開啟'], ['found', '掃到圖片'], ['finish', '看完'], ['photo', '拍照'], ['video', '錄影']]
const DAYS = 30
const [W, H, TOP] = [600, 120, 16]

function lastDays(): string[] {
  const now = Date.now()
  return Array.from({ length: DAYS }, (_, i) => new Date(now - (DAYS - 1 - i) * 86400_000).toISOString().slice(0, 10))
}

/** A round number at or above `n`. */
function ceiling(n: number): number {
  const step = 10 ** Math.floor(Math.log10(Math.max(1, n)))
  return [1, 2, 5, 10].map((k) => k * step).find((v) => v >= n) ?? n
}

const short = (day: string) => `${+day.slice(5, 7)}/${+day.slice(8)}`

export function Visits({ stats }: { stats: DayCount[] }) {
  const [event, setEvent] = useState('open')
  const [at, setAt] = useState<number | null>(null)
  const days = lastDays()
  const total = (e: string) => stats.filter((s) => s.event === e).reduce((n, s) => n + s.count, 0)
  const values = days.map((d) => stats.find((s) => s.day === d && s.event === event)?.count ?? 0)
  const max = ceiling(Math.max(...values, 4))
  const name = EVENTS.find(([e]) => e === event)![1]
  const slot = W / DAYS
  const bar = slot - 6
  return (
    <div className="visits">
      <div className="measures" role="group" aria-label="要看的數字">
        {EVENTS.map(([e, label]) => (
          <button key={e} type="button" aria-pressed={e === event} onClick={() => setEvent(e)}><small>{label}</small><b>{count(total(e))}</b></button>
        ))}
      </div>
      <figure>
        <figcaption>每日{name}次數，最近 30 天</figcaption>
        <div className="plot">
          <svg viewBox={`0 0 ${W} ${H + 20}`} role="img" aria-label={`每日${name}次數，合計 ${total(event)}`}>
            {[0, 0.5, 1].map((s) => <line key={s} x1="0" x2={W} y1={TOP + (1 - s) * (H - TOP)} y2={TOP + (1 - s) * (H - TOP)} className="rule" />)}
            {values.map((v, i) => {
              const tall = (v / max) * (H - TOP)
              const r = Math.min(4, tall)
              const x = i * slot + 3
              return (
                <g key={days[i]} onPointerEnter={() => setAt(i)} onPointerLeave={() => setAt(null)}>
                  <rect x={i * slot} y="0" width={slot} height={H} fill="transparent" />
                  {v > 0 && <path className={at === i ? 'mark on' : 'mark'} d={`M${x} ${H}V${H - tall + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${H}z`} />}
                </g>
              )
            })}
            {[0, 10, 20, 29].map((i) => <text key={i} x={i * slot + slot / 2} y={H + 16} textAnchor={i === 0 ? 'start' : i === 29 ? 'end' : 'middle'} dx={i === 0 ? -slot / 2 : i === 29 ? slot / 2 : 0}>{short(days[i])}</text>)}
            <text x={W} y={TOP - 5} textAnchor="end">{count(max)}</text>
          </svg>
          {at !== null && <div className="tooltip" style={{ left: `${((at + 0.5) / DAYS) * 100}%` }}><b>{count(values[at])}</b> {short(days[at])}</div>}
        </div>
        <div className="sr"><table><caption>每日{name}次數</caption><tbody>{days.map((d, i) => <tr key={d}><th>{d}</th><td>{values[i]}</td></tr>)}</tbody></table></div>
      </figure>
    </div>
  )
}
