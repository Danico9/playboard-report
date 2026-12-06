// ─── Cobertura por ámbito (notas COVERAGE_NOTES de src/config/notes.js) ───
// Dos formatos (parseCoverage elige uno; ver al final):
//
// A) Casos por apartado (parseCases). Cada encabezado de nivel 2 de la nota es un ámbito. Sus números salen de:
//  1. El propio encabezado, si los trae: «## Pagos — 28 casos · 19 ✅» (también «cases», «–» o «-»).
//     Mandan sobre el conteo porque el autor puede excluir casos o sumar otros con sus propios criterios.
//  2. Si no, se cuentan los casos del apartado (incluidos sus subapartados):
//     - filas de tabla con una celda que solo tiene el estado (✅ ❌ 🟡 ⚠️ 🚫 ⏳ ⬜);
//     - elementos de lista que empiezan por un estado o una casilla ([x] / [ ]).
//     Cuentan como automatizados ✅ y [x]; el resto de estados, como casos sin automatizar.
//
// B) Tabla de porcentajes (parsePercentTable), p. ej. un resumen ejecutivo:
//     | Módulo | Specs | % automatizado | Estado |
//     | [Pagos](#pagos) | 5 | ~88% | ✅ Completo |
//    La primera tabla con una columna de porcentajes («88%», «~88 %», «88,5%») en la mayoría de sus filas.
//    Cada fila es una barra: el nombre es la primera celda (si es un enlace a un apartado de la nota, se enlaza)
//    y las demás columnas se muestran como texto. Una fila sin porcentaje («N/A») sale sin barra.

const HEADING_RE = /^(?:\d+(?:\.\d+)*\.?\s*)?(.+?)\s+[—–-]\s+(\d+)\s+(?:casos?|cases?)\b(?:\s*\([^)]*\))?\s*·\s*(\d+)\s*✅/i
const STATE_RE = /^(✅|❌|🟡|⚠️?|🚫|⏳|⬜|\[[ xX]\])/u
const isDone = (state) => state === '✅' || /^\[[xX]\]$/.test(state)
const cellsOf = (line) => line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
const isSeparator = (line) => /^\|?[\s:|-]+\|?$/.test(line) && line.includes('-')

// Estado de una fila de tabla: la primera celda que solo contiene un estado
function rowState(line) {
  return cellsOf(line).find((c) => STATE_RE.test(c) && c.replace(STATE_RE, '').trim() === '') ?? null
}

// headings: los de la nota tal como los da /api/notes (con su slug), para enlazar cada ámbito con su apartado
function parseCases(markdown, headings) {
  const h2 = headings.filter((h) => h.level === 2)
  const sections = []
  let current = null
  let inCode = false
  const lines = markdown.split('\n').map((l) => l.trim())
  lines.forEach((line, i) => {
    if (/^(```|~~~)/.test(line)) inCode = !inCode
    if (inCode) return
    if (/^##\s/.test(line)) {
      current = { heading: h2[sections.length], total: 0, done: 0 }
      sections.push(current)
      return
    }
    if (!current) return
    if (line.startsWith('|')) {
      // La cabecera de la tabla (la fila seguida del separador) no es un caso
      if (isSeparator(line) || isSeparator(lines[i + 1] ?? '')) return
      const state = rowState(line)
      if (state) {
        current.total++
        if (isDone(state)) current.done++
      }
      return
    }
    const item = line.match(/^(?:[-*+]|\d+\.)\s+(.*)/)
    const state = item?.[1].match(STATE_RE)?.[1]
    if (state) {
      current.total++
      if (isDone(state)) current.done++
    }
  })

  const rows = []
  for (const s of sections) {
    if (!s.heading) continue
    const m = s.heading.text.match(HEADING_RE)
    if (m) rows.push({ slug: s.heading.slug, name: m[1], total: +m[2], done: +m[3], source: 'heading' })
    else if (s.total > 0) {
      const name = s.heading.text.replace(/^\d+(?:\.\d+)*\.?\s*/, '')
      rows.push({ slug: s.heading.slug, name, total: s.total, done: s.done, source: 'count' })
    }
  }
  return rows
}

const PERCENT_RE = /^~?\s*(\d+(?:[.,]\d+)?)\s*%$/
// Texto de una celda sin el Markdown de enlaces, negritas y código
const plain = (cell) => cell.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim()

function parsePercentTable(markdown, headings) {
  const lines = markdown.split('\n').map((l) => l.trim())
  let inCode = false
  for (let i = 0; i < lines.length; i++) {
    if (/^(```|~~~)/.test(lines[i])) inCode = !inCode
    if (inCode || !lines[i].startsWith('|') || !isSeparator(lines[i + 1] ?? '')) continue
    // Tabla: cabecera en i, separador en i + 1 y filas hasta la primera línea que no empiece por «|»
    const header = cellsOf(lines[i]).map(plain)
    const body = []
    for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j++) body.push(cellsOf(lines[j]))
    i += 1 + body.length
    if (!body.length) continue
    const col = header.findIndex((_, c) => c > 0 && body.filter((r) => PERCENT_RE.test(r[c] ?? '')).length * 2 >= body.length)
    if (col < 0) continue
    return body.map((cells) => {
      const link = /^\[([^\]]*)\]\(#([^)]+)\)$/.exec(cells[0] ?? '')
      const name = plain(cells[0] ?? '')
      // El apartado del enlace de la celda o, si no lo hay, el que se llama igual
      const slug = (link && headings.find((h) => h.slug === link[2])?.slug) || headings.find((h) => plain(h.text) === name)?.slug || null
      const m = PERCENT_RE.exec(cells[col] ?? '')
      const pct = m ? Math.min(100, Number(m[1].replace(',', '.'))) : null
      const extra = header
        .map((label, c) => ({ label, value: plain(cells[c] ?? ''), c }))
        .filter((x) => x.c !== 0 && x.c !== col && x.value)
        .map(({ label, value }) => ({ label, value }))
      return { name, slug, pct, raw: plain(cells[col] ?? ''), extra }
    }).filter((r) => r.name)
  }
  return []
}

// { kind: 'cases', rows: [{ slug, name, total, done, source }] } | { kind: 'percent', rows: [{ name, slug, pct, raw, extra }] } | null
// Una nota puede tener los dos formatos (un resumen con porcentajes y casos marcados en sus apartados): mandan los casos
// si el autor puso los números en los encabezados y, si no, el formato que dé más filas (en empate, los casos)
export function parseCoverage(markdown, headings) {
  const cases = parseCases(markdown, headings)
  const percent = parsePercentTable(markdown, headings)
  if (cases.length && (cases.some((r) => r.source === 'heading') || cases.length >= percent.length)) return { kind: 'cases', rows: cases }
  return percent.length ? { kind: 'percent', rows: percent } : null
}
