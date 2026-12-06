// ─── Pasos del test con la imagen real de la pantalla ───
// Alternativa ligera al visor de trazas de Playwright: lista de pasos y, para el elegido, el fotograma del screencast
// de justo antes o justo después (ver lib/trace.js). Las imágenes son las reales, no la reconstrucción del DOM.

import { useEffect, useRef, useState } from 'react'
import AnsiBlock from './AnsiBlock'
import { loadTraceSteps } from '../lib/trace'
import { fmtDuration, fmtNum } from '../lib/format'
import { t } from '../i18n'

const mb = (bytes) => fmtNum(Math.round((bytes / 1048576) * 10) / 10)

export default function TraceSteps({ url, openShot }) {
  const [state, setState] = useState({ status: 'loading', loaded: 0, total: 0 })
  const [selected, setSelected] = useState(0)
  const [phase, setPhase] = useState('after')
  const listRef = useRef(null)

  useEffect(() => {
    let alive = true
    let result = null
    loadTraceSteps(url, (loaded, total) => alive && setState({ status: 'loading', loaded, total }))
      .then((r) => {
        result = r
        if (!alive) return r.dispose()
        // Se empieza por el primer paso con error (si lo hay), que suele ser lo que se viene a ver
        const failed = r.steps.findIndex((s) => s.error)
        setSelected(failed >= 0 ? failed : 0)
        setState({ status: 'ready', ...r })
      })
      .catch((e) => alive && setState({ status: 'error', error: e.message }))
    return () => {
      alive = false
      result?.dispose()
    }
  }, [url])

  // El paso elegido siempre a la vista en la lista (sin scrollIntoView, que movería también el panel del test)
  useEffect(() => {
    const list = listRef.current
    const el = list?.querySelector('[aria-current="true"]')
    if (!el) return
    const l = list.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    if (r.top < l.top) list.scrollTop -= l.top - r.top
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom
  }, [selected, state.status])

  if (state.status === 'loading') {
    return (
      <div className="muted small" role="status">
        {state.total
          ? t('Leyendo la traza… {loaded} de {total} MB', { loaded: mb(state.loaded), total: mb(state.total) })
          : t('Leyendo la traza…')}
      </div>
    )
  }
  if (state.status === 'error') return <div className="muted small">{t('No se pudo leer la traza: {error}', { error: state.error })}</div>
  if (!state.steps.length) return <div className="muted small">{t('La traza no tiene pasos.')}</div>

  const { steps, images, startTime } = state
  const step = steps[selected]
  const sha1 = step[phase] ?? step.after ?? step.before
  const src = sha1 ? images.get(sha1) : null

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected((i) => Math.min(steps.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      setPhase(e.key === 'ArrowLeft' ? 'before' : 'after')
    }
  }

  return (
    <div className="trace-steps" onKeyDown={onKeyDown}>
      <ol className="trace-step-list" ref={listRef} aria-label={t('Pasos del test')}>
        {steps.map((s, i) => (
          <li key={s.id}>
            <button
              className={`trace-step${i === selected ? ' on' : ''}${s.error ? ' failed' : ''}`}
              style={{ paddingLeft: 10 + s.depth * 14 }}
              aria-current={i === selected}
              onClick={() => setSelected(i)}
            >
              <span className="trace-step-title">{s.error && <span aria-hidden="true">✕ </span>}{s.title}</span>
              <span className="trace-step-time">{fmtDuration(s.end - s.start)}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className="trace-step-view">
        <div className="row wrap">
          <div className="seg" role="group" aria-label={t('Momento de la imagen')}>
            <button className={phase === 'before' ? 'on' : ''} aria-pressed={phase === 'before'} onClick={() => setPhase('before')}>{t('Antes')}</button>
            <button className={phase === 'after' ? 'on' : ''} aria-pressed={phase === 'after'} onClick={() => setPhase('after')}>{t('Después')}</button>
          </div>
          <span className="small muted">
            {t('Paso {n} de {total}', { n: fmtNum(selected + 1), total: fmtNum(steps.length) })} · +{fmtDuration(step.start - startTime)}
          </span>
        </div>
        <div className="trace-step-title-full">
          {step.error && <span className="chip failed">✕ {t('Error')}</span>} {step.title}
        </div>
        {src
          ? <img className="trace-step-img" src={src} alt={t('Pantalla en el paso «{title}»', { title: step.title })} onClick={() => openShot(src)} />
          : <div className="muted small">{t('No hay imagen de la pantalla para este paso.')}</div>}
        {step.error && <AnsiBlock text={step.error} />}
        <div className="small muted">{t('Imágenes reales de la pantalla grabadas en la traza. Usa ↑ ↓ para cambiar de paso y ← → para antes o después.')}</div>
      </div>
    </div>
  )
}
