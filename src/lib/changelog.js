// ─── Novedades (CHANGELOG.md de la raíz del proyecto) ───
// Va dentro de la app al compilar (import «?raw» de Vite): dev, ejecutable y versión web enseñan las novedades de su
// propia versión, sin API ni carpetas. Cada «## AAAA-MM-DD» es una fecha. En este navegador se recuerda la última fecha
// vista: si hay alguna posterior, el enlace «Novedades» lleva la marca «Nuevo». La primera vez se da todo por visto
// (no se avisa de todo el historial).

import { useSyncExternalStore } from 'react'
import changelog from '../../CHANGELOG.md?raw'

export const CHANGELOG = changelog
const KEY = 'playboard-changelog-seen'

// Fechas de las entradas, de más reciente a más antigua
export const CHANGELOG_DATES = [...changelog.matchAll(/^##\s+(\d{4}-\d{2}-\d{2})\s*$/gm)].map((m) => m[1]).sort().reverse()
const latest = CHANGELOG_DATES[0] ?? null

const listeners = new Set()
function readSeen() {
  try {
    const seen = localStorage.getItem(KEY)
    if (seen == null && latest) {
      localStorage.setItem(KEY, latest)
      return latest
    }
    return seen
  } catch {
    return latest // Sin almacenamiento: nunca se avisa
  }
}
let seen = readSeen()

export const hasNews = () => !!latest && (!seen || latest > seen)

export function markChangelogSeen() {
  if (!latest || seen === latest) return
  seen = latest
  try {
    localStorage.setItem(KEY, latest)
  } catch {
    // Sin almacenamiento disponible: dura hasta recargar
  }
  listeners.forEach((l) => l())
}

export const useHasNews = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), hasNews)
