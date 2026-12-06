# Novedades

Registro de los cambios de playboard-report, de más reciente a más antiguo. Cada entrada indica el commit donde está.
La versión web (https://danico9.github.io/playboard-report/) se publica sola con cada cambio en `master`.

## 2026-12-06

### Añadido

- **Novedades dentro de la app** (`3eed6c1`): este registro se puede leer en la pantalla **Novedades** (menú lateral, grupo Documentación), con
  un índice por fechas. El enlace lleva la marca **Nuevo** cuando hay novedades desde la última vez que la abriste en ese navegador.
- **Registro de novedades** (`161e7d4`): este fichero, `CHANGELOG.md`.
- **Exportar el periodo** (`ea54b95`): botón **⤓ Exportar** en el Resumen. Con el periodo y el entorno que estás viendo, descarga
  un **resumen en Markdown** (cifras frente al periodo anterior, módulos, tests más problemáticos, errores y ejecuciones) o
  **CSV** de tests, ejecuciones o errores. Se genera en el navegador y sale en el idioma de la interfaz (en castellano, CSV con
  `;` y coma decimal para Excel).
- **Comparar dos ejecuciones** (`db40d2a`): pantalla nueva `/comparar`, desde el botón **⇄ Comparar** del detalle de una ejecución.
  Las dos ejecuciones lado a lado con sus diferencias y los tests que cambian, agrupados: empeoran, error distinto, mismo fallo,
  ahora flaky, nuevos, ya no están, a o desde saltado, mejoran, más lentos y sin cambios.
- **Porcentaje automatizado por módulo** (`f8deeab`): la portada de Notas muestra una tarjeta por cada nota de cobertura y entiende,
  además de los casos por apartado, una tabla con una columna de porcentajes (un resumen por módulo). Notas por defecto:
  `COVERAGE.md` y `AUTOMATION.md`; `COVERAGE_NOTE` en `notes.local.js` admite una lista.
- **Timeline por worker** (`4322571`): en el detalle de una ejecución, una fila por worker y una barra por intento en su hora real,
  con zoom, ocupación de cada worker y clic para abrir el test.
- **Pasos del test con imágenes** (`9a515b5`): en el panel de un test con traza, la lista de pasos (con el que falla marcado) y la
  imagen real de la pantalla antes y después de cada uno. Se ve aunque el panel central del visor de trazas de Playwright salga
  en blanco.
- **Recarga más rápida en la versión web** (`46f8072`): al recargar o abrir otra pestaña se aprovechan los datos ya leídos y, si hay
  que leer la carpeta, se ve solo «Leyendo la carpeta…» en lugar de la bienvenida.

### Corregido

- **Versión web: se perdían las marcas «Comprobado» y los entornos** (`332e096`): tras recargar no aparecían y la siguiente marca
  sobrescribía `reviews.json` (y `environments.json`) solo con ella. Venía de `5fb0984`.

### Limitaciones conocidas

- En el visor de trazas de Playwright (también el del propio reporte), el panel central puede salir en blanco si la aplicación
  probada tiene un `<style media="print">`: Playwright guarda los estilos sin sus atributos. Usa la tira de imágenes de arriba
  del visor o «Pasos del test con imágenes».

## 2026-11-02

- **Seguridad** (`1d2dffc`): la API solo responde a `localhost` o una IP (contra el DNS rebinding) y las notas se abren aisladas.

## 2026-11-01

- **Versión web** (`32e5823`): los reportes se abren en un origen aislado. Licencia: todos los derechos reservados (antes MIT).

## 2026-10-29

- **Versión web** (`7953c61`, `5fb0984`): «Importar» igual que en escritorio y «Añadir zips…».

## 2026-10-25

- **Versión web** (`3991121`, `e9ab084`): la app en el navegador, sin servidor, publicada en GitHub Pages.
- **Documentación** (`43ac747`): capturas actualizadas con la demo.

## 2026-10-08

- **Fallos comprobados** (`ca2688d`): marca personal «Comprobado: OK» o «Sigue fallando», informe imprimible de una ejecución y
  filtros «Con todo su describe» y «Todos».

## 2026-09-29

- **Entornos** (`21c33e3`): detección del entorno de cada ejecución, nombres y fusiones, y filtro por entorno.
- **Ejecutable** (`71fdb1e`): el ejecutable genérico ya no incluye la configuración local al compilarlo desde PowerShell.

## 2026-09-28

- **Errores** (`bdec2df`): errores nuevos y resueltos, histórico de errores, visor de trazas y vídeo integrado.
- **Cobertura por ámbito** (`bf58027`): genérica, contando los casos de cada apartado.
- **Tests eliminados y paginación** (`c3877ea`) de las listas largas.

## 2026-09-27

- **Primera versión** (`c628f07`): dashboard local de reportes de Playwright y visor de notas.
- **Módulos por tag, importar carpetas y ejecutable autocontenido** (`455a63f`).
- **Índice de tests tipo Playwright, tests por módulo e importación persistente** (`f0fdd5f`, `e8bd835`).
