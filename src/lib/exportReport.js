// ─── Exportar un periodo (botón «Exportar» del Resumen) ───
// Los mismos números que las pantallas (lib/stats.js) para el periodo y el entorno elegidos, en un fichero que se genera
// en el navegador (funciona igual en escritorio, ejecutable y web, y no sale nada del equipo):
//   - Resumen en Markdown: cifras con el periodo anterior, módulos, tests más problemáticos, errores y ejecuciones.
//   - CSV de tests, de ejecuciones y de errores.
// Los textos van en el idioma de la interfaz. Los CSV en castellano usan «;» y coma decimal (lo que espera Excel en
// español) y en inglés «,» y punto; llevan BOM para que Excel lea bien los acentos.

import { STATUS, STATUS_ORDER } from '../config/status'
import { moduleName } from '../config/modules'
import { getLang, t } from '../i18n'
import { envById, envLabel, hasEnvironments } from './environments'
import { fmtDate, fmtDuration, fmtNum, fmtPct } from './format'
import { periodLabel } from './period'
import { moduleRows, signatureRows, successRate, sumStats, testRows } from './stats'

const TOP = 20

// ctx: lo que devuelve useReport() (summary, period, env, runs, prevRuns, runIndexes)
function collect(ctx) {
  const { summary, runs, prevRuns, runIndexes } = ctx
  const rows = testRows(summary, runIndexes)
  return {
    stats: sumStats(runs.map((r) => r.stats)),
    prevStats: prevRuns?.length ? sumStats(prevRuns.map((r) => r.stats)) : null,
    avgDuration: runs.reduce((a, r) => a + r.duration, 0) / runs.length,
    prevAvgDuration: prevRuns?.length ? prevRuns.reduce((a, r) => a + r.duration, 0) / prevRuns.length : null,
    rows,
    modules: moduleRows(rows, runIndexes),
    sigs: signatureRows(summary, runIndexes),
  }
}

const envOf = (summary, run) => (hasEnvironments(summary) ? envLabel(envById(summary, run.env)) : '')
const testName = (meta) => [...(meta.path ?? []), meta.title].join(' › ')
const mainError = (summary, r) => {
  const sig = [...r.sigs][0]
  return sig != null ? summary.signatures[sig]?.title ?? '' : ''
}

// Nombre de fichero: playboard-<desde>_<hasta>[-<entorno>]-<qué>.<ext>
export function exportFileName(ctx, what, ext) {
  const { runs, env } = ctx
  const span = runs.length ? `${runs[0].date}_${runs.at(-1).date}` : 'sin-datos'
  const envPart = env ? `-${env.replace(/[^\w-]+/g, '-')}` : ''
  return `playboard-${span}${envPart}-${what}.${ext}`
}

// ─── Markdown ───

const cellMd = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
const tableMd = (head, rows) => [
  `| ${head.map(cellMd).join(' | ')} |`,
  `|${head.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${r.map(cellMd).join(' | ')} |`),
].join('\n')

function signed(value, format) {
  if (value == null) return ''
  if (!value) return '='
  return `${value > 0 ? '+' : '−'}${format(Math.abs(value))}`
}

export function summaryMarkdown(ctx) {
  const { summary, period, env, runs } = ctx
  const d = collect(ctx)
  const { stats, prevStats } = d
  const rate = successRate(stats)
  const prevRate = prevStats ? successRate(prevStats) : null
  const pp = (v) => `${fmtNum(Math.round(v * 1000) / 10)} pp`
  const lines = []

  lines.push(`# ${t('Resumen de pruebas')} — ${periodLabel(period)}`, '')
  const meta = [
    env && hasEnvironments(summary) ? `${t('Entorno')}: ${envLabel(envById(summary, env))}` : null,
    `${fmtNum(runs.length)} ${runs.length === 1 ? t('ejecución') : t('ejecuciones')}`,
    t('del {from} al {to}', { from: fmtDate(runs[0].date), to: fmtDate(runs.at(-1).date) }),
    t('generado el {date}', { date: fmtDate(new Date().toISOString(), 'd MMM yyyy') }),
  ].filter(Boolean)
  lines.push(meta.join(' · '), '')

  lines.push(`## ${t('Cifras')}`, '')
  const fig = [[t('% de éxito'), fmtPct(rate), prevRate != null ? fmtPct(prevRate) : '', prevRate != null ? signed(rate - prevRate, pp) : '']]
  fig.push([t('Ejecuciones'), fmtNum(runs.length), ctx.prevRuns?.length ? fmtNum(ctx.prevRuns.length) : '', ctx.prevRuns?.length ? signed(runs.length - ctx.prevRuns.length, fmtNum) : ''])
  for (const k of STATUS_ORDER) fig.push([STATUS[k].plural, fmtNum(stats[k]), prevStats ? fmtNum(prevStats[k]) : '', prevStats ? signed(stats[k] - prevStats[k], fmtNum) : ''])
  fig.push([t('Duración media'), fmtDuration(d.avgDuration), d.prevAvgDuration ? fmtDuration(d.prevAvgDuration) : '', d.prevAvgDuration ? signed(d.avgDuration - d.prevAvgDuration, fmtDuration) : ''])
  lines.push(tableMd(['', t('Periodo'), t('Periodo anterior'), t('Diferencia')], fig), '')
  lines.push(`_${t('Pasados, flaky, fallidos y saltados suman los resultados de todas las ejecuciones del periodo.')}_`, '')

  lines.push(`## ${t('Por módulo')}`, '')
  lines.push(tableMd(
    [t('Módulo'), t('Tests'), t('% de éxito'), STATUS.failed.plural, STATUS.flaky.plural, STATUS.skipped.plural],
    d.modules.map((m) => [`${moduleName(m.module)} (${m.module})`, fmtNum(m.tests), m.rate != null ? fmtPct(m.rate) : '—', fmtNum(m.failed), fmtNum(m.flaky), fmtNum(m.skipped)]),
  ), '')

  const worst = d.rows.filter((r) => (r.failed || r.flaky) && !r.removed).sort((a, b) => b.failed - a.failed || b.flaky - a.flaky || a.rate - b.rate).slice(0, TOP)
  lines.push(`## ${t('Tests más problemáticos')}`, '')
  lines.push(worst.length
    ? tableMd(
      [t('Test'), t('Módulo'), STATUS.failed.plural, STATUS.flaky.plural, t('% de éxito'), t('Último estado'), t('Error principal')],
      worst.map((r) => [testName(r.meta), r.module, fmtNum(r.failed), fmtNum(r.flaky), r.rate != null ? fmtPct(r.rate) : '—', STATUS[r.last]?.label ?? r.last, mainError(summary, r)]),
    )
    : t('Ningún test ha fallado ni ha sido flaky en este periodo.'), '')

  lines.push(`## ${t('Errores más frecuentes')}`, '')
  lines.push(d.sigs.length
    ? tableMd(
      [t('Error'), t('Ubicación'), t('Veces'), t('Tests'), t('Estado')],
      d.sigs.slice(0, TOP).map((s) => [s.info?.title ?? '', s.info?.location ?? '', fmtNum(s.count), fmtNum(s.tests.size), s.gone ? t('Ya no aparece') : s.isNew ? t('Nuevo') : t('Activo')]),
    )
    : t('Sin errores en este periodo.'), '')

  lines.push(`## ${t('Ejecuciones')}`, '')
  lines.push(tableMd(
    [t('Fecha'), t('Hora'), ...(hasEnvironments(summary) ? [t('Entorno')] : []), t('Suite'), t('% de éxito'), ...STATUS_ORDER.map((k) => STATUS[k].plural), t('Duración')],
    [...runs].reverse().map((r) => [fmtDate(r.date), r.time, ...(hasEnvironments(summary) ? [envOf(summary, r)] : []), r.suite, fmtPct(successRate(r.stats)), ...STATUS_ORDER.map((k) => fmtNum(r.stats[k])), fmtDuration(r.duration)]),
  ), '')
  lines.push(`_${t('Generado con playboard-report.')}_`, '')
  return lines.join('\n')
}

// ─── CSV ───

const csvFormat = () => (getLang() === 'en' ? { sep: ',', dec: '.' } : { sep: ';', dec: ',' })

function toCsv(head, rows) {
  const { sep, dec } = csvFormat()
  const cell = (v) => {
    if (v == null) return ''
    if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', dec) : ''
    let s = String(v)
    // Que una hoja de cálculo no lo tome como fórmula
    if (/^[=+\-@]/.test(s)) s = `'${s}`
    return /["\r\n]/.test(s) || s.includes(sep) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '﻿' + [head, ...rows].map((r) => r.map(cell).join(sep)).join('\r\n') + '\r\n'
}

const pct100 = (rate) => (rate == null ? null : rate * 100)
const seconds = (ms) => (ms == null ? null : ms / 1000)

export function testsCsv(ctx) {
  const { summary } = ctx
  const { rows } = collect(ctx)
  const sorted = [...rows].sort((a, b) => a.module.localeCompare(b.module) || a.meta.file.localeCompare(b.meta.file) || testName(a.meta).localeCompare(testName(b.meta)))
  return toCsv(
    [t('Módulo'), t('Fichero'), t('Proyecto'), t('Test'), t('Ejecuciones'), ...STATUS_ORDER.map((k) => STATUS[k].plural), t('% de éxito'), t('Duración media (s)'), t('Último estado'), t('Error principal'), t('Eliminado')],
    sorted.map((r) => [r.module, r.meta.file, r.meta.project, testName(r.meta), r.n, ...STATUS_ORDER.map((k) => r[k]), pct100(r.rate), seconds(r.avgDur), STATUS[r.last]?.label ?? r.last, mainError(summary, r), r.removed ? t('Sí') : '']),
  )
}

export function runsCsv(ctx) {
  const { summary, runs } = ctx
  return toCsv(
    [t('Fecha'), t('Hora'), t('Entorno'), t('Suite'), t('Rama'), t('Commit'), t('Tests'), ...STATUS_ORDER.map((k) => STATUS[k].plural), t('% de éxito'), t('Duración (s)'), 'ID'],
    [...runs].reverse().map((r) => [r.date, r.time, envOf(summary, r), r.suite, r.branch ?? '', r.commit?.short ?? '', r.stats.total, ...STATUS_ORDER.map((k) => r.stats[k]), pct100(successRate(r.stats)), seconds(r.duration), r.id]),
  )
}

export function errorsCsv(ctx) {
  const { summary } = ctx
  const { sigs } = collect(ctx)
  const date = (i) => summary.runs[i]?.date ?? ''
  return toCsv(
    [t('Error'), t('Ubicación'), t('Veces'), STATUS.failed.plural, STATUS.flaky.plural, t('Tests afectados'), t('Primera vez'), t('Última vez'), t('Estado')],
    sigs.map((s) => [s.info?.title ?? '', s.info?.location ?? '', s.count, s.failed, s.flaky, s.tests.size, date(s.first), date(s.last), s.gone ? t('Ya no aparece') : s.isNew ? t('Nuevo') : t('Activo')]),
  )
}

export function downloadText(name, text, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
