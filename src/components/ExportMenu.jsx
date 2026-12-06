// ─── Botón «Exportar» del Resumen: el periodo y el entorno que se están viendo, en Markdown o CSV ───
// Ver lib/exportReport.js. Es un <details>, así que se abre y se cierra con teclado sin código propio.

import { useRef } from 'react'
import { downloadText, errorsCsv, exportFileName, runsCsv, summaryMarkdown, testsCsv } from '../lib/exportReport'
import { t } from '../i18n'

const OPTIONS = [
  ['summary', 'md', 'text/markdown', summaryMarkdown, 'Resumen (Markdown)', 'Cifras, módulos, tests más problemáticos, errores y ejecuciones: para pegar en Jira, Confluence o un correo'],
  ['tests', 'csv', 'text/csv', testsCsv, 'Tests (CSV)', 'Una fila por test del periodo con sus resultados'],
  ['runs', 'csv', 'text/csv', runsCsv, 'Ejecuciones (CSV)', 'Una fila por ejecución del periodo'],
  ['errors', 'csv', 'text/csv', errorsCsv, 'Errores (CSV)', 'Una fila por error agrupado del periodo'],
]

export default function ExportMenu({ report }) {
  const ref = useRef(null)
  const run = ([what, ext, type, build]) => {
    downloadText(exportFileName(report, what, ext), build(report), type)
    if (ref.current) ref.current.open = false
  }
  return (
    <details className="export-menu" ref={ref}>
      <summary className="btn" title={t('Descargar el periodo y el entorno que estás viendo')}>⤓ {t('Exportar')}</summary>
      <div className="export-list" role="menu">
        {OPTIONS.map((o) => (
          <button key={o[0]} role="menuitem" onClick={() => run(o)}>
            <b>{t(o[4])}</b>
            <span className="small muted">{t(o[5])}</span>
          </button>
        ))}
      </div>
    </details>
  )
}
