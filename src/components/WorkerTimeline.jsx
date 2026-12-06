// ─── Timeline por worker (detalle de una ejecución) ───
// Una fila por worker y una barra por intento de cada test, colocada en su hora real. Sirve para ver qué alarga la
// ejecución, si algún worker se queda parado y qué se ejecutaba a la vez cuando falló algo. Las filas las reconstruye
// lib/timeline.js. Clic en una barra: abre el panel de ese test.

import { useMemo, useState } from 'react'
import { STATUS } from '../config/status'
import { buildTimeline, axisTicks } from '../lib/timeline'
import { fmtDuration, fmtPct } from '../lib/format'
import { numberLocale, t } from '../i18n'

const ZOOMS = [1, 2, 4, 8]
const KINDS = ['passed', 'flaky', 'failed']
const tickLabel = (ms) => (ms === 0 ? '0' : fmtDuration(ms))

export default function WorkerTimeline({ tests, timeZone, onOpen }) {
  const [open, setOpen] = useState(false)
  const [zoom, setZoom] = useState(1)
  const tl = useMemo(() => buildTimeline(tests), [tests])
  if (!tl) return null

  const total = Math.max(1, tl.end - tl.start)
  const pct = (ms) => `${(ms / total) * 100}%`
  const occupancy = tl.lanes.reduce((s, l) => s + l.busy, 0) / (tl.lanes.length * total)
  const ticks = axisTicks(total, 8 * zoom)
  const time = (ms) => new Date(ms).toLocaleTimeString(numberLocale(), { timeZone })

  const describe = (it) => {
    const s = STATUS[it.kind]
    const retry = it.index > 0 ? ` · ${t('Reintento {n}', { n: it.index })}` : ''
    return `${s.icon} ${[...it.test.path, it.test.title].join(' › ')} — ${s.label}${retry} · ${fmtDuration(it.end - it.start)} · ${time(it.start)}`
  }

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>{t('Timeline por worker')}</h2>
          <p>{t('Cuándo se ejecutó cada test en cada worker. Clic en una barra para ver el test.')}</p>
        </div>
        <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? t('Ocultar') : t('Mostrar')}</button>
      </div>
      {open && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="row wrap" style={{ justifyContent: 'space-between' }}>
            <div className="row wrap small text-2">
              {KINDS.map((k) => (
                <span key={k} className="row" style={{ gap: 6 }}>
                  <span className={`tl-swatch ${k}`} aria-hidden="true">{k !== 'passed' ? STATUS[k].icon : ''}</span>
                  {k === 'flaky' ? t('Pasa en un reintento') : STATUS[k].label}
                </span>
              ))}
              <span className="muted">· {t('Ocupación media de los workers: {pct}', { pct: fmtPct(occupancy, 0) })}</span>
            </div>
            <div className="seg" role="group" aria-label={t('Zoom')}>
              {ZOOMS.map((z) => (
                <button key={z} className={zoom === z ? 'on' : ''} aria-pressed={zoom === z} onClick={() => setZoom(z)}>×{z}</button>
              ))}
            </div>
          </div>

          <div className="tl-wrap">
            <div className="tl-labels">
              {tl.lanes.map((lane, i) => (
                <div key={i} className="tl-label" title={t('Ocupado el {pct} del tiempo', { pct: fmtPct(lane.busy / total, 0) })}>
                  {t('Worker {n}', { n: i + 1 })} <span className="muted">{fmtPct(lane.busy / total, 0)}</span>
                </div>
              ))}
            </div>
            <div className="tl-scroll">
              <div className="tl" style={{ width: `${zoom * 100}%` }}>
                <div className="tl-axis">
                  {ticks.map((ms) => <span key={ms} className="tl-tick" style={{ left: pct(ms) }}>{tickLabel(ms)}</span>)}
                </div>
                {ticks.map((ms) => <span key={ms} className="tl-gridline" style={{ left: pct(ms) }} aria-hidden="true" />)}
                {tl.lanes.map((lane, i) => (
                  <div key={i} className="tl-lane" role="list" aria-label={t('Worker {n}', { n: i + 1 })}>
                    {lane.items.map((it) => (
                      <button
                        key={`${it.test.testId}-${it.index}`}
                        role="listitem"
                        className={`tl-bar ${it.kind}`}
                        style={{ left: pct(it.start - tl.start), width: pct(it.end - it.start) }}
                        title={describe(it)}
                        aria-label={describe(it)}
                        onClick={() => onOpen(it.test)}
                      >
                        {it.kind !== 'passed' && STATUS[it.kind].icon}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="small muted">
            {t('Las filas se reconstruyen con las horas de inicio: Playwright cambia el número de worker cada vez que lo reinicia (tras un fallo). Los saltados no aparecen.')}
          </div>
        </div>
      )}
    </div>
  )
}
