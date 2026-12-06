// ─── Novedades (/novedades): el CHANGELOG.md del proyecto con el visor de Markdown de las notas ───
// Al abrirla se da por visto lo último (desaparece la marca «Nuevo» del menú; ver lib/changelog.js).

import { useEffect } from 'react'
import GithubSlugger from 'github-slugger'
import Markdown from '../components/Markdown'
import { CHANGELOG, markChangelogSeen } from '../lib/changelog'
import { fmtDate } from '../lib/format'
import { getLang, t } from '../i18n'

// Índice por fechas, con los mismos anclajes que pone el visor (rehype-slug usa github-slugger)
const slugger = new GithubSlugger()
const DATES = [...CHANGELOG.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => ({ text: m[1], slug: slugger.slug(m[1]) }))
slugger.reset()

export default function Changelog() {
  useEffect(() => {
    markChangelogSeen()
  }, [])
  return (
    <div className="page">
      <div className="changelog">
        <article style={{ minWidth: 0 }}>
          {getLang() === 'en' && <div className="issue" style={{ marginBottom: 14 }}>{t('Las novedades están escritas en castellano.')}</div>}
          <Markdown>{CHANGELOG}</Markdown>
        </article>
        <aside className="toc">
          <div className="t">{t('Fechas')}</div>
          {DATES.map((d) => (
            <a key={d.slug} href={`#${d.slug}`}>{/^\d{4}-\d{2}-\d{2}$/.test(d.text) ? fmtDate(d.text) : d.text}</a>
          ))}
        </aside>
      </div>
    </div>
  )
}
