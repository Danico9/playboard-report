// ─── Pasos de una traza de Playwright con sus imágenes ───
// Lee el zip de la traza (el mismo fichero que «Descargar trace») en el navegador y saca la lista de pasos del test
// y, para cada uno, la imagen real de la pantalla (los fotogramas del screencast que graba Playwright) justo antes y
// justo después. No usa las capturas del DOM del visor de Playwright, que pueden salir distintas de la página real.
//
// Dentro del zip:
//   test.trace         pasos del test runner (before/after con callId y parentId): hooks, acciones, expect, test.step…
//   <n>-trace.trace    lo que graba el navegador de cada contexto: acciones (con stepId → paso del test y pageId)
//                      y screencast-frame (pageId, sha1, frameSwapWallTime)
//   resources/<sha1>   las imágenes de esos fotogramas
// Cada .trace empieza con context-options (wallTime + monotonicTime): con eso todos los tiempos se pasan a hora real.

import { strFromU8, unzipSync } from 'fflate'

const HIDDEN_GROUPS = new Set(['configuration', 'getter']) // los que el visor de Playwright oculta por defecto
const IMAGE_TYPES = { jpeg: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
// La imagen «después» puede llegar un poco más tarde que el final de la acción (lo que tarda en pintarse)
const AFTER_MARGIN_MS = 250

const parseLines = (u8) => {
  const out = []
  for (const line of strFromU8(u8).split('\n')) {
    if (!line) continue
    try { out.push(JSON.parse(line)) } catch { /* línea cortada: se ignora */ }
  }
  return out
}

// Descarga el zip informando del progreso (bytes leídos, total si se conoce)
async function download(url, onProgress) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
  const total = Number(r.headers.get('content-length')) || 0
  if (!r.body) return new Uint8Array(await r.arrayBuffer())
  const reader = r.body.getReader()
  const chunks = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    onProgress?.(loaded, total)
  }
  const out = new Uint8Array(loaded)
  let o = 0
  for (const c of chunks) { out.set(c, o); o += c.length }
  return out
}

const wallOffset = (events) => {
  const co = events.find((e) => e.type === 'context-options')
  return co && co.wallTime != null && co.monotonicTime != null ? co.wallTime - co.monotonicTime : 0
}

const errorText = (error) => (!error ? null : typeof error === 'string' ? error : error.message ?? error.error?.message ?? JSON.stringify(error))

// Pasos: los del test runner (test.trace) si los hay; si no (traza grabada sin @playwright/test), las acciones del navegador
function buildSteps(testEvents, libEvents) {
  // [evento, desfase a hora real] de la fuente elegida
  const source = testEvents.length
    ? testEvents.map((e) => [e, wallOffset(testEvents)])
    : libEvents.flatMap((events) => { const o = wallOffset(events); return events.map((e) => [e, o]) })
  const befores = new Map()
  const afters = new Map()
  const offsets = new Map()
  for (const [e, o] of source) {
    if (e.type === 'before') { befores.set(e.callId, e); offsets.set(e.callId, o) }
    else if (e.type === 'after') afters.set(e.callId, e)
  }
  // Página de cada paso: la de la acción del navegador que lo ejecutó (stepId)
  const pageOfStep = new Map()
  for (const events of libEvents) for (const e of events) if (e.type === 'before' && e.pageId) pageOfStep.set(e.stepId ?? e.callId, e.pageId)

  const steps = []
  const depthOf = new Map()
  for (const b of befores.values()) {
    const parent = b.parentId ? befores.get(b.parentId) : null
    // Lo que va dentro de un hook (fixtures, preparación) no interesa paso a paso: queda el hook como una fila
    if (parent && (parent.method === 'hook' || depthOf.get(b.parentId) === -1)) { depthOf.set(b.callId, -1); continue }
    if (HIDDEN_GROUPS.has(b.group)) { depthOf.set(b.callId, -1); continue }
    const depth = parent ? (depthOf.get(b.parentId) ?? -1) + 1 : 0
    depthOf.set(b.callId, depth)
    const a = afters.get(b.callId)
    const o = offsets.get(b.callId)
    const start = b.startTime + o
    const end = a?.endTime != null && a.endTime > 0 ? a.endTime + o : start
    steps.push({
      id: b.callId,
      title: b.title || b.apiName || [b.class, b.method].filter(Boolean).join('.'),
      depth: Math.max(0, depth),
      start,
      end,
      error: errorText(a?.error),
      pageId: pageOfStep.get(b.callId) ?? b.pageId ?? null,
    })
  }
  steps.sort((x, y) => x.start - y.start)
  return steps
}

// Fotogramas del screencast, en hora real y ordenados, por página
function buildFrames(libEvents) {
  const byPage = new Map()
  const all = []
  for (const events of libEvents) {
    const o = wallOffset(events)
    for (const e of events) {
      if (e.type !== 'screencast-frame' || !e.sha1) continue
      const f = { sha1: e.sha1, time: e.frameSwapWallTime ?? e.timestamp + o, pageId: e.pageId }
      all.push(f)
      if (!byPage.has(e.pageId)) byPage.set(e.pageId, [])
      byPage.get(e.pageId).push(f)
    }
  }
  all.sort((a, b) => a.time - b.time)
  for (const list of byPage.values()) list.sort((a, b) => a.time - b.time)
  return { all, byPage }
}

// Último fotograma hasta «time» (o el primero, si todos son posteriores)
function frameAt(list, time) {
  if (!list?.length) return null
  let lo = 0
  let hi = list.length - 1
  if (list[0].time > time) return list[0]
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (list[mid].time <= time) lo = mid
    else hi = mid - 1
  }
  return list[lo]
}

// { steps: [{ id, title, depth, start, end, error, before, after }], startTime, images: Map(sha1 → url), dispose() }
// before/after: sha1 de la imagen (o null). La URL de cada imagen sale de images.
export async function loadTraceSteps(url, onProgress) {
  const zip = await download(url, onProgress)
  const traces = unzipSync(zip, { filter: (f) => f.name.endsWith('.trace') })
  const testEvents = traces['test.trace'] ? parseLines(traces['test.trace']) : []
  const libEvents = Object.entries(traces)
    .filter(([name]) => name !== 'test.trace')
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([, data]) => parseLines(data))

  const steps = buildSteps(testEvents, libEvents)
  const frames = buildFrames(libEvents)
  const needed = new Set()
  for (const s of steps) {
    const list = (s.pageId && frames.byPage.get(s.pageId)) || frames.all
    s.before = frameAt(list, s.start)?.sha1 ?? null
    s.after = frameAt(list, s.end + AFTER_MARGIN_MS)?.sha1 ?? null
    if (s.before) needed.add(`resources/${s.before}`)
    if (s.after) needed.add(`resources/${s.after}`)
  }

  const files = needed.size ? unzipSync(zip, { filter: (f) => needed.has(f.name) }) : {}
  const images = new Map()
  for (const [name, data] of Object.entries(files)) {
    const sha1 = name.slice('resources/'.length)
    const type = IMAGE_TYPES[sha1.split('.').pop().toLowerCase()] ?? 'image/jpeg'
    images.set(sha1, URL.createObjectURL(new Blob([data], { type })))
  }
  const startTime = steps.length ? Math.min(...steps.map((s) => s.start)) : 0
  return { steps, startTime, images, dispose: () => images.forEach((u) => URL.revokeObjectURL(u)) }
}
