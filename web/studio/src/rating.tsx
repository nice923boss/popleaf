/** How well a picture can be recognised. */
import { useEffect, useRef } from 'react'
import type { Issue, Report, TargetReport } from '../../shared/types/report.ts'
import { drawHeat, level } from '../../shared/rating.ts'
import { count, percent, size } from '../../shared/format.ts'
import { Icon } from './ui.tsx'

export function Stars({ value, short }: { value: number; short?: boolean }) {
  const [, tone, word] = level(value)
  return (
    <span className={`stars ${tone}`}>
      <span aria-hidden="true" style={{ '--share': value / 5 } as React.CSSProperties}>★★★★★</span>
      <b>{value.toFixed(1)}</b>
      {!short && <em>{word}</em>}
    </span>
  )
}

/** The picture with its hard-to-recognise areas shaded. */
export function Heat({ src, heat, alt, on = true }: { src: string; heat: string; alt: string; on?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current) drawHeat(ref.current, heat)
  }, [heat])
  return (
    <span className="heat">
      <img src={src} alt={alt} />
      <canvas ref={ref} hidden={!on} />
    </span>
  )
}

export function Facts({ t }: { t: TargetReport }) {
  return (
    <>
      <dl className="facts">
        <div><dt>模擬掃描成功率</dt><dd>{percent(t.scanRate)}</dd></div>
        <div><dt>有細節的面積</dt><dd>{percent(t.coverage)}</dd></div>
        <div><dt>特徵點</dt><dd>{count(t.features)}</dd></div>
      </dl>
      {t.advice.length > 0 && <ul className="advice">{t.advice.map((a) => <li key={a}>{a}</li>)}</ul>}
    </>
  )
}

function Issues({ list, tone }: { list: Issue[]; tone: 'bad' | 'warn' }) {
  return (
    <ul className={`issues ${tone}`}>
      {list.map((i) => <li key={i.at + i.message}><Icon name={tone === 'bad' ? 'close' : 'warn'} /><span><code>{i.at}</code>{i.message}</span></li>)}
    </ul>
  )
}

export function ReportView({ report }: { report: Report }) {
  return (
    <div className="report">
      {report.errors.length > 0 && <Issues list={report.errors} tone="bad" />}
      {report.warnings.length > 0 && <Issues list={report.warnings} tone="warn" />}
      {report.targets.length > 0 && (
        <ul className="lines">
          {report.targets.map((t) => <li key={t.id}><span>辨識圖 <code>{t.id}</code></span><Stars value={t.stars} /></li>)}
          {report.models.map((m) => <li key={m.path}><span>模型 <code>{m.path}</code></span><span>{count(m.triangles)} 個三角形{m.animations.length > 0 && `，${m.animations.length} 段動作`}</span></li>)}
          <li><span>檔案</span><span>{report.files} 個，共 {size(report.bytes)}</span></li>
        </ul>
      )}
    </div>
  )
}
