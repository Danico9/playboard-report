# Arquitectura

## Flujo de datos

```
reports/*.zip ──(pantalla Importar)──▶ reports/playwright-reports/<id>/index.html + data/
                                                   │
                           scripts/ingest-reports.mjs (al arrancar y cuando cambia algo)
                                                   │
                                                   ▼
                          .cache/data/summary.json + runs/<id>.json (+ caché .raw.json)
                                                   │
       server/api.mjs (API local + avisos)  ◀── plugin de Vite (npm run dev) o server/standalone.mjs (ejecutable)
                                                   │
                                                   ▼
                                    App React (src/) ◀── notes/**/*.md
```

En la versión web (`npm run build:web`) no hay servidor: el mismo `server/api.mjs`, con la ingesta, se ejecuta en un *service worker* del navegador
sobre la carpeta que elige el usuario (ver [Versión web](#versión-web-web-npm-run-buildweb)).

## De dónde salen los datos

El `index.html` del reporter HTML de Playwright lleva los resultados **embebidos** como un zip en base64:

```
... data:application/zip;base64,<BASE64> ...
```

Ese zip interno contiene:

- `report.json`: metadatos de la ejecución (`startTime`, `duration`, `stats`, `projectNames`, `metadata.gitCommit`, `metadata.ci`) y la lista de tests por fichero, sin detalle.
- `<fileId>.json`: uno por spec, con los resultados completos de cada test. Cada intento (`results[]`) incluye `status`, `duration`, `retry`, `errors[].message` (con códigos ANSI), `steps` y `attachments`: capturas, `error-context`, stdout y trace.

Mapeo de estados: `expected` → pasado, `unexpected` → fallido, `flaky` → flaky (pasó tras reintentar), `skipped` → saltado.

## Ingesta (`scripts/ingest-reports.mjs`)

- Recorre `reports/playwright-reports/*/index.html`, extrae el zip embebido y **normaliza** cada ejecución:
  - `date` y `time` locales, según `PLAYBOARD_TZ` o la zona del sistema;
  - `stats`, commit, rama y enlaces al CI;
  - por cada test:
    - **clave estable** `proyecto|fichero|describe › título`, para seguir el mismo test entre ejecuciones;
    - módulo automático (convención `<prefijo>-<NNN>-<módulo>` o carpeta del spec), tags e identificadores de spec (`crud-009`);
    - intentos con su error, capturas y stdout;
    - motivo de salto: `test.skip()` o no ejecutado.
- **Firmas de error.** Agrupan errores iguales. Se calculan con la primera línea del mensaje, el `Locator:`, el `Expected:` y la ubicación `at fichero:línea`, sustituyendo los números largos por `#`.
- **Salida:**
  - `summary.json`: ejecuciones, metadatos de tests, `results[clave] = [[runIndex, outcome, duración, firma, reintentos], …]` y firmas. Lo carga la app al arrancar.
  - `runs/<id>.json`: el detalle de una ejecución. Se carga al abrirla.
- **Incremental.** `manifest.json` guarda el tamaño y la fecha de cada `index.html`. Los que no cambian se reconstruyen desde `runs/<id>.raw.json` (el JSON de Playwright sin `steps`), sin volver a leer el HTML. Si cambia el formato de salida, hay que subir `SCHEMA_VERSION`.
- **Zips.** `listZips()` lista los reportes que contiene cada zip sin descomprimirlo entero. Los zips dentro de otro zip no se abren (un zip de zips puede ocupar varios GB y se lee entero en memoria): ese zip sale como no válido con un aviso para descomprimirlo en `reports/`. `importZip()` extrae los reportes que falten, valida cada uno y solo entonces borra el zip.
- **Carpetas sueltas.** `listFolders()` busca, en cada carpeta de `reports/` (salvo `playwright-reports/`), subcarpetas con `index.html` hasta 4 niveles, sin entrar en `data/` ni `trace/`. `importFolder()` valida cada reporte y lo mueve a `playwright-reports/<id>` con `moveDir()` (reintenta si Windows bloquea la carpeta y, si no puede, copia y borra). Los duplicados se borran y después solo se eliminan las carpetas que han quedado vacías: cualquier otro fichero del usuario se conserva.
- `GET /api/zips` devuelve zips y carpetas (`kind: 'zip' | 'folder'`), y `POST /api/zips/import` recibe `{ items: [{ kind, name }] }`.

## Entornos (`server/environments.mjs`)

- **Detección (ingesta).** Cada ejecución lleva `run.signal = { key, source, value, hosts }`. La clave sale, por este orden, de `metadata.environment`/`metadata.env` (`meta:<valor>`), `metadata.baseURL` (`host:<dominio>`), el dominio más frecuente en las URLs de los detalles de cada spec, con los pasos incluidos (`host:<dominio>`; sin los dominios del CI ni los de documentación como `playwright.dev`), y la rama del CI (`branch:<rama>`). Sin nada de eso, `key` es `null`. `countHosts()` se calcula al leer el HTML (antes de quitar los `steps`) y se guarda en `runs/<id>.raw.json`.
- **Decisiones del usuario.** Se guardan en `reports/environments.json`, uno de los dos ficheros que escribe la interfaz (el otro es `reports/reviews.json`). Está en `reports/` y no en `.cache/` para que no se pierda al regenerar la caché y para que acompañe a los reportes (también junto al ejecutable):

  ```json
  {
    "version": 1,
    "environments": [{ "id": "pre", "name": "Preproducción" }],
    "signals": { "host:pre.example.com": "pre", "branch:release": "pre" },
    "runs": { "<runId>": "pre" },
    "dismissed": ["host:otro.example.com"]
  }
  ```

  Varias señales con el mismo entorno = entornos fusionados. `runs` son las asignaciones a mano (tienen prioridad). `dismissed` son las señales que el usuario ha dejado sin nombre, para no volver a preguntar.
- **Resolución (API).** `applyEnvironments()` se aplica al servir `/api/summary` (no en la ingesta: cambiar un nombre no obliga a reprocesar nada). Añade `run.env` (id del entorno con nombre, la propia señal si no lo tiene o `_none`) y `run.envManual`, y `summary.environments` con sus señales, número de ejecuciones, fechas y `pending` (sin nombre y sin descartar, solo si hay más de un entorno).
- **Cliente.** El filtro va en la URL (`?env=`) y lo aplica `useReport()`. `compareRuns()` y «Anterior/Siguiente» usan la ejecución adyacente del mismo entorno (`adjacentRunIndex()` en `lib/stats.js`).

## Fallos comprobados (`server/reviews.mjs`)

- Marca personal que el usuario pone a un test fallido o flaky de una ejecución: «Comprobado: OK» (p. ej. tras repetirlo en local) o «Sigue fallando» (para anotar el porqué de un fallo que no se ha podido solucionar; en rojo). **No toca la ingesta ni las métricas**: solo se muestra al lado.
- Se guarda en `reports/reviews.json` (fuera de `.cache/`, como `environments.json`), por ejecución y por la clave estable del test:

  ```json
  { "version": 1, "runs": { "<runId>": { "<proyecto|fichero|describe › título>": { "verdict": "ok", "reason": "fixed", "note": "…", "at": "<ISO>" } } } }
  ```

  `verdict` es `ok` o `failing` (sin él, `ok`: marcas anteriores). `reason` es opcional y depende del veredicto: con `ok`, `environment`, `transient`, `fixed` u `other`; con `failing`, `environment`, `bug`, `test` u `other`. Al cambiar de veredicto se renueva `at`. La nota se limita a 500 caracteres.
- **Cliente.** `lib/reviews.js` (`useReviews()`, `saveReview()`, `clearReview()`, motivos) y `components/Review.jsx`: `ReviewToggle` (columna «Comprobado» de `RunDetail`), `ReviewPanel` (panel del test en `TestDrawer`) y `ReviewBadge` (historial de `TestDetail`). `HistoryStrip` marca las celdas comprobadas si recibe `reviews` y `testKey`.

## Módulos

El módulo que se muestra lo decide el cliente (`moduleOfTest` en `src/config/modules.js`), por este orden: tag `@module:<id>` del test, reglas `MODULE_RULES` de `modules.local.js` (por tag o por ruta), módulo automático de la ingesta y, al final, `general`. Después se aplican los alias (`MODULE_ALIASES`) y los nombres legibles (`MODULES`).

## API local (`server/api.mjs`)

`/api/*` y `/reports/**` solo responden si la cabecera `Host` es `localhost` o una IP (si no, 403), para evitar el *DNS rebinding*; en la versión web (service worker) no hay cabecera `Host`. `/api/notes/file` se sirve con `Content-Security-Policy: sandbox`: una nota HTML o SVG abierta directamente no ejecuta JavaScript en el origen de la app.

| Ruta | Respuesta |
|---|---|
| `GET /api/summary` | `summary.json` con los entornos aplicados (`run.env`, `environments`) |
| `POST /api/environments` | `{ action, … }`: `name` (`key`, `name`), `merge` (`key`, `env`), `dismiss`/`undismiss`/`unlink` (`key`), `rename` (`env`, `name`; si el nombre ya existe, fusiona), `delete` (`env`) y `assignRun` (`run`, `env` o `null`). Exige la cabecera `x-playboard: 1` |
| `GET /api/reviews` | Fallos comprobados (`reports/reviews.json`) |
| `POST /api/reviews` | `{ action: 'set', run, test, reason?, note? }` o `{ action: 'clear', run, test }`. Exige la cabecera `x-playboard: 1` |
| `GET /api/runs/:id` | Detalle de una ejecución |
| `GET /api/info` | Zona horaria y rutas de las carpetas |
| `GET /api/zips` | Zips de `reports/` y su estado |
| `POST /api/zips/import` | `{ files: [...] }`. Exige la cabecera `x-playboard: 1` |
| `GET /api/notes` | Índice de notas con sus encabezados |
| `GET /api/notes/file?path=` | Contenido de una nota |
| `GET /api/notes/search?q=` | Búsqueda de texto en las notas |
| `GET /api/events` | Server-Sent Events: `playboard:data`, `playboard:zips`, `playboard:notes`, `playboard:reviews` |
| `GET /reports/**` | Ficheros de los reportes (capturas, vídeos, trazas, `index.html` original y visor de trazas `trace/`). Admite `Range` para poder moverse por los vídeos |

Todas las rutas de ficheros se validan para no salir de su carpeta. `createApi()` devuelve el middleware y `handleFsEvent()`, que recibe los cambios de ficheros: en desarrollo los da el watcher de Vite (`plugins/vite-plugin-playboard.js`) y en el ejecutable `fs.watch`. Los avisos llegan al navegador por Server-Sent Events (`/api/events`) y la app recarga solo lo necesario.

## Ejecutable (`npm run build:exe`)

`scripts/build-exe.mjs` genera una [Single Executable Application](https://nodejs.org/api/single-executable-applications.html) de Node.js:

1. `vite build` → `dist/`.
2. `rolldown` empaqueta `server/standalone.mjs` (con la API y la ingesta) en `build/server.cjs`.
3. `node --experimental-sea-config` crea el blob con el servidor y los ficheros de `dist/` como *assets*.
4. Copia el binario de Node e inyecta el blob con `postject`. En macOS se quita y se vuelve a poner una firma ad-hoc.

El resultado va a `release/playboard-report-<sistema>-<arquitectura>/`, con `reports/`, `notes/` y un `README.txt`. Al arrancar, `server/standalone.mjs` fija `PLAYBOARD_ROOT` en la carpeta del ejecutable (antes de cargar la ingesta, por eso la importa dinámicamente), sirve la app desde los *assets* incrustados, escucha solo en `127.0.0.1` (puerto 4174 o el siguiente libre) y abre el navegador. `npm start` usa el mismo servidor leyendo `dist/` del proyecto.

Configuración local (`src/config/*.local.js`):

- `npm run build:exe`: se incluyen en la compilación, igual que en `npm run dev`. Los nombres de módulos y las categorías de notas quedan dentro del ejecutable.
- `npm run build:exe:generic` (= `npm run build:exe -- --no-local-config`): se define `VITE_PLAYBOARD_NO_LOCAL=1` y `config/modules.js` y `config/notes.js` ignoran los `*.local.js`
  (igual que en la demo), así que no llegan al bundle. Es el ejecutable genérico para compartir fuera del equipo.
- En ningún caso se incrustan reportes ni notas: se leen de `reports/` y `notes/` junto al ejecutable.
- La opción llega como argumento o, si PowerShell se come el `--`, como configuración de npm (`npm_config_local_config` vacía o `false`): se aceptan las dos.
  Cualquier otro argumento, o una variable `npm_config_*local_conf*` con otro nombre (una errata), detiene el script sin generar nada. Al terminar, avisa de qué tipo de ejecutable ha generado.

## Versión web (`web/`, `npm run build:web`)

Una web estática (GitHub Pages) que funciona igual que la app de escritorio sin servidor ni datos propios: cada usuario elige su carpeta y todo ocurre en su navegador.

```
GitHub Pages ── solo ficheros: app, sw.js, trace-viewer/, demo.zip
       │
Navegador ── App React (src/, VITE_PLAYBOARD_WEB) ──fetch <base>/api/*, <base>/reports/**──▶ service worker (web/sw.js)
                                                                                                │
                              server/api.mjs + ingesta, con node:fs → web/shims/fs.js (en memoria)
                                                                                                │
             carpeta del usuario (File System Access API)  +  caché en OPFS («.cache/data»)  +  la carpeta elegida en IndexedDB
```

- **`web/sw.js`**: responde a `<base>/api/*` ejecutando el **middleware real** de `server/api.mjs` (adapta `Request`/`Response` a los `req`/`res` de Node),
  y a `<base>/reports/**` leyendo el fichero de la carpeta (con `Range`, para los vídeos, y la cabecera `Content-Security-Policy: sandbox`: un reporte o un adjunto HTML/SVG se abre en un origen aislado y su JavaScript no puede usar el permiso sobre la carpeta). Como un documento aislado no tiene `localStorage`, a cada HTML se le antepone uno en memoria, con el tema que pasa la app (`?theme=`, `originalReportUrl()`). El visor de trazas del reporte (`trace/index.html`) no funciona aislado: el service worker sirve en su lugar una página propia que carga la traza en el visor publicado (`trace-viewer/`). Añade `/api/web/reload` (vuelve a leer la carpeta; con `?reuse=1`, al abrir o recargar la página, aprovecha lo que ya tenga cargado de esa carpeta si el navegador no ha parado el service worker, y mientras tanto `<WebGate>` muestra solo «Leyendo la carpeta…», no la bienvenida), contesta `204` a `/api/events`
  (no hay avisos en vivo) y `POST /api/web/add-zip` («Añadir zips…» de Importar: copia en `reports/` un zip elegido en el navegador). Antes de `/api/zips` y
  `/api/zips/import` vuelve a mirar qué hay suelto en `reports/` y lee los zips (`loadLoose()`): «Importar» es el de escritorio, con los mismos borrados y movimientos.
  En `/api/info` cambia las rutas internas (`/data/…`) por el nombre de la carpeta elegida, para la guía de Importar. Las navegaciones a rutas de la app devuelven siempre el `index.html`.
- **`web/shims/`**: `rolldown` empaqueta el service worker cambiando `node:fs`, `node:path` y `node:url` por estos sustitutos. `fs.js` es un sistema de ficheros
  **síncrono en memoria**: antes de procesar se carga de la carpeta (`reports/*.json`, solo el tamaño y la fecha de cada `index.html`, los zips y carpetas sueltas de `reports/`, `notes/**/*.md` y la caché de OPFS)
  y de los `index.html` solo se leen los nuevos o cambiados (misma marca `tamaño:fecha` que la ingesta). Al terminar, `flush()` escribe en la carpeta o en OPFS lo que haya cambiado
  (un fichero movido se copia desde su original y luego se borra este; las carpetas se borran solo si han quedado vacías).
  `process.env` (con `PLAYBOARD_ROOT=/data`) y `Buffer.from(base64)` se definen en la cabecera del bundle.
- **`web/folder.js`**: la carpeta elegida se guarda en IndexedDB (`{ kind: 'folder', handle }` o `{ kind: 'opfs', name }` para los datos de ejemplo), donde la leen la página y el
  service worker. Vale la carpeta que contiene `reports/` (y `notes/`) o la propia `reports/`. El permiso solo se puede pedir desde la página.
- **Cliente** (`src/lib/webMode.js`, `src/components/Welcome.jsx`): `WEB_MODE` (`VITE_PLAYBOARD_WEB`), `appUrl()` (todas las URLs absolutas de la app pasan por ella:
  GitHub Pages sirve la app en `/<repositorio>/`; en la app normal la base es `/` y no cambia nada) y el estado de la carpeta (`useWebGate()`).
  `App.jsx` envuelve el router en `<WebGate>`: hasta que hay datos se ve la bienvenida (elegir carpeta, seguir con la de la última vez o ver los datos de ejemplo),
  con ejemplos de qué carpeta elegir (`components/FolderGuide.jsx`: árboles de carpetas que funcionan, a medias o no). Al leer otra carpeta, `onFolderLoaded()` avisa a `store.js`,
  que vacía su caché para que no se vean datos de la anterior, y «Cambiar carpeta» vuelve a la raíz de la app.
  En `Layout` aparecen la marca **Web**, la carpeta con «Recargar datos» y «Cambiar carpeta». «Importar» es la misma pantalla con
  una zona más, `AddZips`, para elegir o arrastrar zips (`addZipFiles()`), que se copian en `reports/` y aparecen como pendientes. `store.js` no abre `EventSource`.
- **Descargas y trazas**: Chrome no pasa las descargas por el service worker y el visor de trazas de cada reporte registra su propio service worker (que no existe sin servidor).
  En modo web, «Descargar trace» descarga un `blob:` y «Abrir trace» abre el visor oficial de Playwright publicado en `trace-viewer/` (copiado de `playwright-core`
  al compilar, con su licencia) y le pasa la traza con `postMessage({ method: 'load', params: { trace: Blob } })` cuando avisa con `{ method: 'ready' }`.
- **`scripts/build-web.mjs`**: `vite build` con `VITE_PLAYBOARD_WEB=1` y `VITE_PLAYBOARD_NO_LOCAL=1` (sin `*.local.js`) y la base de `--base` o `PLAYBOARD_WEB_BASE`;
  el service worker; el visor de trazas; `demo.zip` (los reportes y notas de `.demo/`, que la bienvenida copia a OPFS con «Ver con datos de ejemplo»; con ellos se usan los nombres de
  módulo de la demo, `setDemoModuleNames()`); `404.html` (copia del `index.html`, para los enlaces directos antes de que haya service worker) y `.nojekyll`.
  `scripts/serve-web.mjs` (`npm run preview:web`) sirve `dist-web/` como GitHub Pages. `.github/workflows/pages.yml` la publica en cada push a `master`.
- **Requisito para el código de `server/` y de la ingesta**: solo pueden usar las funciones de `fs` que implementa `web/shims/fs.js` (`existsSync`, `readFileSync`, `writeFileSync`,
  `renameSync`, `rmSync`, `mkdirSync`, `rmdirSync`, `readdirSync`, `statSync`, `createReadStream`, `watch`), `path` POSIX y nada más de Node fuera de las ramas que la web no usa
  (`standalone.mjs`). Si se usa algo nuevo, hay que añadirlo al sustituto y probar `npm run build:web`.

## Variables de entorno

| Variable | Uso |
|---|---|
| `PLAYBOARD_TZ` | Zona horaria para asignar cada ejecución a un día (por defecto, la del sistema) |
| `PLAYBOARD_DATA_DIR` | Carpeta con `reports/` y `notes/` (por defecto, la raíz del proyecto). La caché va a `.cache/data-<carpeta>` |
| `PLAYBOARD_ROOT` | Raíz de datos y caché. La fija el ejecutable (su propia carpeta) |
| `PLAYBOARD_PORT` | Puerto del servidor de `npm start` y del ejecutable (por defecto 4174) |
| `VITE_PLAYBOARD_DEMO` | La pone `npm run demo`: ignora los `*.local.js` y usa los nombres de módulo de la demo |
| `VITE_PLAYBOARD_NO_LOCAL` | La ponen `build:exe:generic` y `build:web`: compila sin los `*.local.js` |
| `VITE_PLAYBOARD_WEB` | La pone `build:web`: versión web (bienvenida, service worker, «Añadir zips…» en Importar) |
| `PLAYBOARD_WEB_BASE` | Base de la versión web (p. ej. `playboard-report`), si no se pasa `--base` |

## Timeline por worker (`src/lib/timeline.js`, `components/WorkerTimeline.jsx`)

En el detalle de una ejecución, con los intentos de `runs/<id>.json` (`startTime`, `duration`, `worker`, `status`); los saltados no salen. El `worker` es el `workerIndex`
de Playwright, que cambia cada vez que reinicia un worker (tras cada fallo), y el reporte HTML no trae `parallelIndex`: `buildTimeline()` agrupa los intentos por
`workerIndex` (van seguidos en el mismo worker) y coloca cada grupo, por orden de inicio, en la fila que lleve más tiempo libre (con 1,5 s de margen por los relojes)
o en una nueva. Salen tantas filas como workers hubo a la vez. Barras en HTML/CSS con los tokens de estado (fallido con ✕, flaky con ↻), zoom ×1–×8 con scroll horizontal
y ocupación de cada worker. La demo reparte los intentos entre 4 workers como Playwright (primero libre; `workerIndex` nuevo tras un fallo) con un generador aparte,
para no cambiar qué falla en cada ejecución.

## Pasos de una traza (`src/lib/trace.js`, `components/TraceSteps.jsx`)

En el panel del test (`TestDrawer`), «Pasos del test con imágenes de la pantalla» lee la traza en el navegador cuando se despliega (el mismo `…/data/<sha1>.zip` de «Descargar trace»,
por `/reports/**`, así que funciona igual en dev, ejecutable y web) con `fflate`, sin pasar por la API ni guardar nada:

- `test.trace` (test runner): los pasos (`before`/`after` con `callId`, `parentId`, `title`, `error`). Se ocultan los grupos `configuration`/`getter` (como el visor de Playwright)
  y lo que hay dentro de los hooks. Sin `test.trace` (traza grabada sin `@playwright/test`) se usan las acciones del navegador.
- `<n>-trace.trace` (cada contexto): `stepId` → `pageId` de cada acción y los `screencast-frame` (`sha1`, `frameSwapWallTime`). Cada `.trace` empieza con `context-options`
  (`wallTime` y `monotonicTime`), con lo que todo se pasa a hora real.
- Imagen «antes» = último fotograma de esa página hasta el inicio del paso; «después» = último hasta el final + 250 ms (lo que tarda en pintarse). Solo se descomprimen
  esas imágenes (`resources/<sha1>`, segunda pasada de `unzipSync` con `filter`) y se sirven como `blob:` (se liberan al cerrar).

No usa las capturas del DOM del visor de Playwright, que pueden no coincidir con la página real: Playwright guarda cada `<style>` sin atributos y, p. ej., un `<style media="print">`
se aplica siempre en el visor.

## Datos de demostración

`scripts/generate-demo.mjs` crea en `.demo/` unas 40 ejecuciones de una tienda online ficticia con el formato real de Playwright (zip embebido, capturas PNG y error-context), trazas mínimas en los fallos de las 10 últimas ejecuciones (`test.trace` + `0-trace.trace` + fotogramas PNG, para la vista de pasos; solo las últimas para que los datos de ejemplo de la web se copien rápido), dos zips y una carpeta suelta pendientes de importar, un spec clasificado con el tag `@module:catalog`, dos entornos (las ejecuciones nocturnas contra `staging.…`, ya con nombre en `reports/environments.json`, y las de mediodía contra `qa.…`, pendiente de nombrar) y notas de ejemplo. Los datos son deterministas (semilla fija). `scripts/demo.mjs` los genera si faltan y arranca Vite con `PLAYBOARD_DATA_DIR=.demo` en el puerto 5174.

## Idiomas (`src/i18n/`)

- `t('texto en castellano', vars)` devuelve el texto en el idioma activo. En inglés lo busca en `en.js`, cuya clave es el texto exacto en castellano; si no está, muestra el castellano. En desarrollo, los que faltan se acumulan en `window.__i18nMissing`.
- El idioma se guarda en `localStorage` (`playboard-lang`) y se aplica en `<html lang>`. Al cambiarlo, `App.jsx` vuelve a montar el router con `key={lang}`, así que `t()` es una función normal que lee el idioma del módulo, sin hooks.
- `lib/format.js` usa el idioma activo para fechas (`date-fns` con `es`/`enUS`; los patrones también pasan por `t()`), números (`es-ES`/`en-US`) y porcentajes.
- Etiquetas fuera de componentes (estados, periodos, filtros): se traducen al mostrarlas, o con getters (`STATUS`, `SKIP_REASON`, `HEALTH_LABEL`).
- Los mensajes del servidor (logs de ingesta, errores de zips) están en castellano; los que ve el usuario se traducen en el cliente.

## Frontend (`src/`)

- `lib/store.js`: caché de peticiones con `useSyncExternalStore`. Al recargar se mantienen los datos anteriores hasta que llegan los nuevos.
- `lib/usePeriod.js` y `lib/period.js`: el periodo (`?p=week&d=2026-09-22`, `?p=range&from=…&to=…`) vive en la URL.
  Los filtros de cada pantalla también, junto al periodo, con `lib/useUrlFilters.js`: el índice de Tests (`?q=…&s=failed&mod=…&proj=…`)
  y la pestaña «Tests por módulo» de Módulos (`?tab=tests&f=…&view=module|file|list&sort=…`). `DateRangeFilter` (en `PeriodToolbar.jsx`) cambia el periodo a «Rango».
- `lib/environments.js`: filtro de entorno (`?env=`, que `periodSearch()` conserva al navegar), nombres para mostrar y `saveEnvironments()` (`POST /api/environments`). La pantalla es `pages/Environments.jsx` y los componentes comunes (selector, etiqueta, formulario de nombre) están en `components/Environments.jsx`.
- `lib/usePagination.js`: paginación de listas largas. La página va en la URL como `?pg=` (`p` es el tipo de periodo) y se quita al cambiar un filtro
  (`useUrlFilters`) o el periodo; el tamaño de página se guarda en `localStorage` (`playboard-page-size`). `paginate()` corta la lista y `<Pagination>` (en `components/ui.jsx`) pinta los controles.
  En las listas agrupadas (árbol de Tests, tablas por módulo o fichero, detalle de ejecución) se paginan los tests y la cabecera del grupo se repite al principio de cada página; un grupo plegado ocupa un solo hueco.
- `pages/Changelog.jsx` (`/novedades`) + `lib/changelog.js`: el `CHANGELOG.md` de la raíz va dentro de la app al compilar (`import … from '../../CHANGELOG.md?raw'`), así que dev, ejecutable y web enseñan el de su versión sin API. Se pinta con `components/Markdown.jsx` y un índice por fechas (`## AAAA-MM-DD`, con `github-slugger` para los mismos anclajes que `rehype-slug`). La última fecha vista se guarda en `localStorage` (`playboard-changelog-seen`): si hay una posterior, el enlace del menú lleva la marca «Nuevo»; la primera vez se da todo por visto. Solo en castellano (en inglés se avisa).
- `lib/exportReport.js` + `components/ExportMenu.jsx` (botón «Exportar» del Resumen, un `<details>`): con lo que devuelve `useReport()` (periodo y entorno) genera en el navegador `summaryMarkdown()`, `testsCsv()`, `runsCsv()` y `errorsCsv()` con las funciones de `lib/stats.js`, y los descarga como `blob:` (`downloadText()`; no pasa por el service worker, así que funciona igual en la web). Textos con `t()`; CSV con BOM, `;` y coma decimal en castellano, `,` y punto en inglés, y las celdas que empiezan por `= + - @` con un `'` delante para que la hoja de cálculo no las tome como fórmulas. Nombre: `playboard-<desde>_<hasta>[-<entorno>]-<summary|tests|runs|errors>.<md|csv>`.
- `pages/Compare.jsx` (`/comparar?a=<id>&b=<id>`): compara dos ejecuciones cualesquiera solo con `/api/summary` (`results[clave]` trae estado, duración, firma y reintentos por ejecución). `diffRuns()` de `lib/stats.js` clasifica cada test (`DIFF_CATEGORIES`: empeora, error distinto/mismo fallo según la firma, ahora flaky, nuevo, ya no está, a/desde saltado, mejora, sin cambios) y marca los más lentos (+50 % y +5 s). Sin `b`, la última ejecución; sin `a`, la anterior de su entorno (`adjacentRunIndex`). Se entra desde el botón «Comparar» de `RunDetail`.
- `pages/RunReport.jsx` (`/ejecucion/:id/informe`, fuera de `Layout`): informe imprimible de una ejecución. Su tema va en la URL (`?theme=dark`, claro por defecto) y se aplica a `data-theme` mientras está abierto, sin tocar la preferencia guardada;
  `document.title` es el nombre que el navegador propone para el PDF. Los fallidos van en una tabla (error, revisión con su nota y fallos conocidos);
  el resto va en listas por fichero a dos columnas (el proyecto solo se indica en los tests repetidos). Los estilos están en `styles/base.css` (`.report*`, `@media print` y `.no-print`):
  la regla de pantalla estrecha va con `@media screen` porque un A4 impreso mide unos 720 px, y `print-color-adjust: exact` conserva los fondos del modo oscuro. Como es para imprimir, no se pagina.
- `pages/Tests.jsx`: índice tipo reporte de Playwright (carpeta → fichero → `describe` → test). Los tests se ordenan por la línea de `location`.
- `components/TestStatsTable.jsx`: tabla de estadísticas por test, agrupable por módulo o fichero; la usa la pestaña «Tests por módulo» de `pages/Modules.jsx`.
- `lib/importResults.js`: resultados de «Importar» fuera del componente (y en `sessionStorage`), para que sigan a la vista al cambiar de pantalla hasta que se cierren.
- `lib/coverage.js`: `parseCoverage()` saca la cobertura de cada nota de `COVERAGE_NOTES` (`COVERAGE.md` y `AUTOMATION.md` por defecto; `COVERAGE_NOTE` en `notes.local.js`, texto o lista) en uno de dos formatos: casos por apartado `##` (los números del encabezado o, si no los tiene, las filas de tabla y los elementos de lista con estado) o una tabla con una columna de porcentajes (una barra por fila, enlazada al apartado de su primera celda). Si hay los dos, mandan los casos con números en el encabezado o, si no, el que dé más filas. `Notes.jsx` pinta una tarjeta por nota. Recibe los encabezados de `/api/notes` para usar los mismos slugs en los enlaces.
- `lib/stats.js`: cálculos puros (estadísticas por test, módulo y firma de error, y comparación entre ejecuciones). `signatureRows()` marca cada firma como `isNew` (su primera aparición en todo el histórico cae dentro de las ejecuciones pedidas) y `gone` (todos sus tests se han vuelto a ejecutar, sin saltarse, después de su última aparición, o se han eliminado).
  `removedTests()` da los tests eliminados: los que faltan en las últimas `REMOVED_AFTER_RUNS` ejecuciones (`config/status.js`) de una suite en la que sí han aparecido y con su proyecto, mirando todo el histórico.
  Un test saltado sigue apareciendo en el reporte, así que nunca se da por eliminado. `testRows()` lo añade a cada fila como `removed` (`{ lastSeen, lastDate, missing }` o `null`).
- `config/`: estados y colores, módulos y notas. Cada usuario los adapta con `*.local.js` (en el `.gitignore`), que se cargan con `import.meta.glob` si existen.
- `lib/theme.js`: tema oscuro (por defecto) o claro, en `<html data-theme>`. Los tokens de cada tema están en `styles/tokens.css`, y los colores de las gráficas SVG en `config/status.js` (`CHART_THEMES`).
- `pages/`: una pantalla por ruta. `components/`: piezas reutilizables (gráficas, panel de test, visor Markdown…).
