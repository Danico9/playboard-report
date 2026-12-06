// ─── Timeline por worker de una ejecución ───
// Cada intento de un test trae su hora de inicio, su duración y el workerIndex de Playwright. Ese número no sirve como
// fila: Playwright reinicia el worker tras cada fallo y le da uno nuevo (en una ejecución de 3 workers puede haber cientos).
// Las filas se reconstruyen: los intentos con el mismo workerIndex van seguidos en la misma fila y, cuando aparece uno
// nuevo, ocupa la fila que antes haya quedado libre. Así salen tantas filas como workers hubo a la vez.

// Margen para los relojes: un worker nuevo puede empezar unos milisegundos antes de que conste el final del anterior
const OVERLAP_MS = 1500

// Estado de una barra: el del intento, salvo el intento que pasa de un test flaky (en ámbar, como en el resto de la app)
function kindOf(test, attempt) {
  if (attempt.status === 'passed') return test.outcome === 'flaky' ? 'flaky' : 'passed'
  return 'failed' // failed, timedOut, interrupted
}

// tests: los de runs/<id>.json → { lanes: [{ items, busy }], start, end } o null si no hay intentos con hora
export function buildTimeline(tests) {
  const items = []
  for (const test of tests) {
    test.attempts?.forEach((attempt, index) => {
      if (attempt.status === 'skipped' || !attempt.startTime || !(attempt.duration > 0)) return
      const start = Date.parse(attempt.startTime)
      if (Number.isNaN(start)) return
      items.push({ test, attempt, index, start, end: start + attempt.duration, kind: kindOf(test, attempt) })
    })
  }
  if (!items.length) return null

  // Un grupo por workerIndex (los intentos sin worker van cada uno por su cuenta)
  const groups = new Map()
  items.forEach((it, i) => {
    const key = it.attempt.worker != null && it.attempt.worker >= 0 ? `w${it.attempt.worker}` : `x${i}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(it)
  })
  const sorted = [...groups.values()]
    .map((list) => {
      list.sort((a, b) => a.start - b.start)
      return { list, start: list[0].start, end: Math.max(...list.map((x) => x.end)) }
    })
    .sort((a, b) => a.start - b.start || a.end - b.end)

  // Cada grupo a la fila que lleve más tiempo libre; si ninguna lo está, una fila nueva
  const lanes = []
  for (const g of sorted) {
    let best = null
    for (const lane of lanes) if (lane.end <= g.start + OVERLAP_MS && (!best || lane.end < best.end)) best = lane
    if (!best) {
      best = { items: [], end: 0 }
      lanes.push(best)
    }
    best.items.push(...g.list)
    best.end = Math.max(best.end, g.end)
  }

  const start = Math.min(...items.map((x) => x.start))
  const end = Math.max(...items.map((x) => x.end))
  return {
    start,
    end,
    lanes: lanes.map((lane) => ({ items: lane.items, busy: lane.items.reduce((s, x) => s + (x.end - x.start), 0) })),
  }
}

// Marcas del eje: un paso «redondo» para unas 6–10 marcas
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].map((s) => s * 1000)
export function axisTicks(total, target = 8) {
  const step = STEPS.find((s) => total / s <= target) ?? STEPS.at(-1)
  const ticks = []
  for (let t = 0; t <= total; t += step) ticks.push(t)
  return ticks
}
