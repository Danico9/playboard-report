// ─── Comparar dos ejecuciones cualesquiera (/comparar?a=<id>&b=<id>) ───
// Con lo que ya trae /api/summary (estado, duración, firma del error y reintentos de cada test en cada ejecución):
// las dos ejecuciones lado a lado y los tests que cambian de A a B, agrupados (ver diffRuns en lib/stats.js).
// Sin b se compara la última ejecución; sin a, la anterior de su entorno.

import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Empty, ErrorBox, Loading, ModuleTag, Pagination, StatusChip } from '../components/ui'
import { EnvChip } from '../components/Environments'
import { STATUS, STATUS_ORDER } from '../config/status'
import { moduleName, moduleOfTest } from '../config/modules'
import { useSummary } from '../lib/store'
import { DIFF_CATEGORIES, adjacentRunIndex, diffRuns, successRate } from '../lib/stats'
import { envById, envLabel, hasEnvironments } from '../lib/environments'
import { fmtDate, fmtDuration, fmtNum, fmtPct, plural } from '../lib/format'
import { paginate, usePagination } from '../lib/usePagination'
import { t } from '../i18n'

// Etiquetas y explicación de cada categoría (en castellano; se traducen al mostrarlas)
const CATEGORY = {
  worse: { label: 'Empeoran', hint: 'Pasaba (o era flaky) en A y falla en B', tone: 'bad' },
  otherError: { label: 'Error distinto', hint: 'Falla en las dos, pero con otro error', tone: 'bad' },
  sameFail: { label: 'Mismo fallo', hint: 'Falla en las dos con el mismo error', tone: 'bad' },
  flaky: { label: 'Ahora flaky', hint: 'Pasaba a la primera en A y en B necesita reintento', tone: 'warn' },
  new: { label: 'Nuevos', hint: 'Solo están en B', tone: 'neutral' },
  gone: { label: 'Ya no están', hint: 'Solo están en A', tone: 'neutral' },
  skip: { label: 'Cambian a o desde saltado', hint: 'Saltado en una de las dos', tone: 'neutral' },
  better: { label: 'Mejoran', hint: 'Fallaba en A y en B pasa, o era flaky y ahora pasa a la primera', tone: 'good' },
  unchanged: { label: 'Sin cambios', hint: 'Mismo estado en las dos', tone: 'neutral' },
  slower: { label: 'Más lentos', hint: 'Tarda al menos un 50 % y 5 s más en B', tone: 'warn' },
}
const FILTERS = [...DIFF_CATEGORIES.slice(0, -1), 'slower', 'unchanged']
const DEFAULT_FILTERS = FILTERS.filter((c) => c !== 'unchanged')

const runOption = (summary, r) => `${fmtDate(r.date, 'd MMM yyyy')} · ${r.time}${hasEnvironments(summary) ? ` · ${envLabel(envById(summary, r.env))}` : ''} · ${r.suite}`

function RunPicker({ label, summary, value, onChange }) {
  return (
    <label className="stack" style={{ gap: 4, minWidth: 0, flex: 1 }}>
      <span className="small muted">{label}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {[...summary.runs].reverse().map((r) => <option key={r.id} value={r.id}>{runOption(summary, r)}</option>)}
      </select>
    </label>
  )
}

// Diferencia con signo y su tono (bueno/malo) para la tabla de métricas
function Delta({ value, format, higherIsGood }) {
  if (!value) return <span className="delta neutral">=</span>
  const good = higherIsGood ? value > 0 : value < 0
  return <span className={`delta ${good ? 'good' : 'bad'}`}>{value > 0 ? '+' : '−'}{format(Math.abs(value))}</span>
}

export default function Compare() {
  const { data: summary, status, error } = useSummary()
  const [params, setParams] = useSearchParams()
  const pager = usePagination()
  const [filters, setFiltersRaw] = useState(() => new Set(DEFAULT_FILTERS))
  const [query, setQueryRaw] = useState('')
  const [mod, setModRaw] = useState('')
  const withReset = (setter) => (value) => { setter(value); pager.setPage(1) }
  const setFilters = withReset(setFiltersRaw)
  const setQuery = withReset(setQueryRaw)
  const setMod = withReset(setModRaw)

  const runs = summary?.runs ?? []
  const byId = (id) => runs.findIndex((r) => r.id === id)
  let ib = byId(params.get('b'))
  if (ib < 0) ib = runs.length - 1
  let ia = byId(params.get('a'))
  if (ia < 0 && summary) ia = adjacentRunIndex(summary, ib, -1)
  if (ia < 0) ia = Math.max(0, ib - 1)

  const rows = useMemo(() => (summary && runs.length ? diffRuns(summary, ia, ib) : []), [summary, runs.length, ia, ib])
  const counts = useMemo(() => {
    const c = Object.fromEntries(FILTERS.map((k) => [k, 0]))
    for (const r of rows) {
      c[r.category]++
      if (r.slower) c.slower++
    }
    return c
  }, [rows])
  const modules = useMemo(() => [...new Set(rows.map((r) => moduleOfTest(summary.tests[r.key] ?? {})))].sort(), [rows, summary])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (!filters.has(r.category) && !(filters.has('slower') && r.slower)) return false
      const meta = summary.tests[r.key] ?? {}
      if (mod && moduleOfTest(meta) !== mod) return false
      if (!q) return true
      const sigs = [r.a?.[3], r.b?.[3]].map((s) => (s != null ? summary.signatures[s]?.title ?? '' : ''))
      return [meta.title, ...(meta.path ?? []), meta.file, ...sigs].join(' ').toLowerCase().includes(q)
    })
  }, [rows, filters, mod, query, summary])
  const page = paginate(filtered, pager)

  if (status === 'error' && !summary) return <ErrorBox error={error} />
  if (!summary) return <Loading what="ejecuciones" />
  if (runs.length < 2) return <div className="page"><h1>{t('Comparar ejecuciones')}</h1><Empty>{t('Hacen falta al menos dos ejecuciones para comparar.')}</Empty></div>

  const A = runs[ia]
  const B = runs[ib]
  const pick = (which) => (id) => setParams((p) => { const n = new URLSearchParams(p); n.set(which, id); n.delete('pg'); return n })
  const swap = () => setParams((p) => { const n = new URLSearchParams(p); n.set('a', B.id); n.set('b', A.id); n.delete('pg'); return n })
  const toggle = (k) => setFilters((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const allOn = FILTERS.every((k) => filters.has(k))
  const runLink = (r, testId) => `/ejecucion/${encodeURIComponent(r.id)}${testId ? `?t=${encodeURIComponent(testId)}` : ''}`
  const pct = (x) => fmtPct(x)
  const metrics = [
    [t('% de éxito'), successRate(A.stats), successRate(B.stats), (v) => `${fmtNum(Math.round(v * 1000) / 10)} pp`, true, pct],
    ...STATUS_ORDER.map((k) => [<><span style={{ color: STATUS[k].color }} aria-hidden>{STATUS[k].icon} </span>{STATUS[k].plural}</>, A.stats[k], B.stats[k], fmtNum, k === 'skipped' ? null : k === 'passed', fmtNum]),
    [t('Tests'), A.stats.total, B.stats.total, fmtNum, null, fmtNum],
    [t('Duración'), A.duration, B.duration, fmtDuration, false, fmtDuration],
  ]

  const cell = (r, x, run) => {
    if (!x) return <span className="muted small">{t('No está')}</span>
    const testId = summary.tests[r.key]?.testId
    return (
      <Link to={runLink(run, testId)} className="stack" style={{ gap: 2, alignItems: 'flex-start', textDecoration: 'none' }} title={t('Ver el test en esta ejecución')}>
        <StatusChip outcome={x[1]} />{x[4] > 0 && <span className="muted small nowrap">{plural(x[4], 'reintento', 'reintentos')}</span>}
      </Link>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('Comparar ejecuciones')}</h1>
          <p>{t('Qué tests cambian de la ejecución A a la B. Elige cualquiera de las dos.')}</p>
        </div>
      </div>

      <div className="card">
        <div className="row wrap" style={{ alignItems: 'flex-end', gap: 12 }}>
          <RunPicker label={t('Ejecución A (antes)')} summary={summary} value={A.id} onChange={pick('a')} />
          <button className="btn" onClick={swap} title={t('Intercambiar A y B')} aria-label={t('Intercambiar A y B')}>⇄</button>
          <RunPicker label={t('Ejecución B (después)')} summary={summary} value={B.id} onChange={pick('b')} />
        </div>
        {ia === ib && <div className="issue" style={{ marginTop: 12 }}>{t('Has elegido la misma ejecución en A y en B.')}</div>}
        {ia !== ib && A.env !== B.env && hasEnvironments(summary) && (
          <div className="issue" style={{ marginTop: 12 }}>{t('Las dos ejecuciones son de entornos distintos: parte de las diferencias pueden deberse al entorno.')}</div>
        )}
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="table compare-metrics">
            <thead>
              <tr>
                <th />
                <th><Link to={runLink(A)}>A · {fmtDate(A.date, 'd MMM yyyy')} · {A.time}</Link>{hasEnvironments(summary) && <> <EnvChip summary={summary} id={A.env} /></>}</th>
                <th><Link to={runLink(B)}>B · {fmtDate(B.date, 'd MMM yyyy')} · {B.time}</Link>{hasEnvironments(summary) && <> <EnvChip summary={summary} id={B.env} /></>}</th>
                <th className="num">{t('Diferencia')}</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([label, a, b, fmtDiff, higherIsGood, fmtValue], i) => (
                <tr key={i}>
                  <td className="text-2">{label}</td>
                  <td>{fmtValue(a)}</td>
                  <td>{fmtValue(b)}</td>
                  <td className="num">{higherIsGood == null ? <span className="delta neutral">{b - a ? `${b > a ? '+' : '−'}${fmtDiff(Math.abs(b - a))}` : '='}</span> : <Delta value={b - a} format={fmtDiff} higherIsGood={higherIsGood} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card flush">
        <div className="card-head" style={{ flexWrap: 'wrap', paddingBottom: 12 }}>
          <div className="filters">
            <button className={`toggle${allOn ? ' on' : ''}`} aria-pressed={allOn} onClick={() => setFilters(new Set(allOn ? DEFAULT_FILTERS : FILTERS))}
              title={allOn ? t('Ocultar los tests sin cambios') : t('Mostrar también los tests sin cambios')}>
              {t('Todos')}<span className="count">{rows.length}</span>
            </button>
            {FILTERS.map((k) => (
              <button key={k} className={`toggle${filters.has(k) ? ' on' : ''}`} aria-pressed={filters.has(k)} onClick={() => toggle(k)} title={t(CATEGORY[k].hint)}>
                {t(CATEGORY[k].label)}<span className="count">{counts[k]}</span>
              </button>
            ))}
            <input className="input search" placeholder={t('Buscar test, fichero o error…')} value={query} onChange={(e) => setQuery(e.target.value)} />
            <select className="select" value={mod} onChange={(e) => setMod(e.target.value)} aria-label={t('Módulo')}>
              <option value="">{t('Todos los módulos')}</option>
              {modules.map((m) => <option key={m} value={m}>{moduleName(m)}</option>)}
            </select>
          </div>
          <span className="muted small">{t('{a} de {b} tests', { a: filtered.length, b: rows.length })}</span>
        </div>
        {filtered.length === 0 ? <Empty>{ia === ib ? t('Elige dos ejecuciones distintas.') : t('Ningún test coincide con los filtros.')}</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Cambio')}</th><th>{t('Test')}</th><th>{t('Módulo')}</th><th>A</th><th>B</th><th>{t('Error')}</th><th className="num">{t('Duración')}</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((r) => {
                  const meta = summary.tests[r.key] ?? {}
                  const sigA = r.a?.[3] != null ? summary.signatures[r.a[3]] : null
                  const sigB = r.b?.[3] != null ? summary.signatures[r.b[3]] : null
                  const da = r.a && r.a[1] !== 'skipped' ? r.a[2] : null
                  const db = r.b && r.b[1] !== 'skipped' ? r.b[2] : null
                  return (
                    <tr key={r.key}>
                      <td>
                        <div className="stack" style={{ gap: 4, alignItems: 'flex-start' }}>
                          {r.category !== 'unchanged' && <span className={`chip diff-${CATEGORY[r.category].tone}`} title={t(CATEGORY[r.category].hint)}>{t(CATEGORY[r.category].label)}</span>}
                          {r.slower && <span className="chip diff-warn" title={t(CATEGORY.slower.hint)}>{t('Más lento')}</span>}
                          {r.category === 'unchanged' && !r.slower && <span className={`chip diff-${CATEGORY.unchanged.tone}`}>{t(CATEGORY.unchanged.label)}</span>}
                        </div>
                      </td>
                      <td style={{ maxWidth: 380 }}>
                        <Link className="test-title" to={`/test?k=${encodeURIComponent(r.key)}`}>{[...(meta.path ?? []), meta.title].join(' › ')}</Link>
                        <div className="test-sub truncate">{meta.file} · {meta.project}</div>
                      </td>
                      <td><ModuleTag id={moduleOfTest(meta)} /></td>
                      <td>{cell(r, r.a, A)}</td>
                      <td>{cell(r, r.b, B)}</td>
                      <td className="small text-2" style={{ maxWidth: 260 }}>
                        {sigB && <div className="truncate" title={sigB.title}>{sigB.title}</div>}
                        {sigA && (!sigB || r.category === 'otherError') && <div className={sigB ? 'test-sub truncate' : 'truncate muted'} title={sigA.title}>{t('En A:')} {sigA.title}</div>}
                      </td>
                      <td className="num nowrap">
                        {da != null && db != null
                          ? <>{fmtDuration(da)} → {fmtDuration(db)}{db !== da && <div><Delta value={db - da} format={fmtDuration} higherIsGood={false} /></div>}</>
                          : fmtDuration(db ?? da)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <Pagination pager={pager} info={page} unit="tests" />
          </div>
        )}
      </div>
    </div>
  )
}
