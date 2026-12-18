# Ruleta de killers para Dead by Daylight — Diseño

Fecha: 2026-12-17
Estado: aprobado el enfoque A; documento pendiente de aprobación final

## Intención y por qué

Un streamer de Dead by Daylight quiere una ruleta visual que elija un killer
al azar durante el stream. Necesita que la lista de killers esté siempre al
día sin trabajo manual (incluidos los killers nuevos que agregue el juego),
poder corregirla si falta o sobra alguno, y poder descargar la app como
instalable de escritorio y usarla **directamente como fuente de OBS**
(fuente "Navegador") con fondo transparente.

## Objetivos

- Ruleta animada que elige un killer aleatorio y muestra el resultado en grande.
- Lista de killers obtenida automáticamente al abrir la app desde una fuente
  remota, con fallback a la última lista válida guardada y a una lista semilla
  incluida en la app.
- Lista editable por el streamer: agregar un killer personalizado, quitar un
  killer, restaurar la lista. Los cambios persisten entre sesiones y entre
  los distintos puertos/orígenes.
- App de escritorio instalable para Windows (Electron + instalador NSIS).
- Modo overlay para OBS con fondo transparente, servido por la propia app en
  `http://127.0.0.1:<puerto>/?overlay=1`, usable como fuente "Navegador".
- El overlay se controla desde la ventana de la app (y también puede girarse
  desde el propio overlay), con una única ruta de giro sincronizada.
- Funciona sin internet usando la última lista obtenida o la semilla.

## No objetivos

- Auto-actualización, firma de código, instaladores para macOS/Linux.
- Backend propio, cuentas, base de datos, multijugador.
- Elegir survivors, mapas, perks u otros sorteos.
- Internacionalización: textos solo en español.
- Servidor web público; el servidor local es solo para la app y OBS.

## Anti-objetivos (así fallaría)

- Que el streamer tenga que editar un JSON a mano o correr comandos para
  actualizar la lista de killers.
- Pantalla en blanco o error visible si la API remota falla o no hay internet.
- Overlay en OBS con fondo visible, parpadeo o que no se pueda girar desde la
  ventana de control.
- Perder las ediciones de la lista porque cambió el puerto o el origen.
- Que un killer nuevo del juego no aparezca al abrir la app.

## Restricciones

- Windows, Node >= 22.
- React + Vite para la UI, Electron para el escritorio, electron-builder para
  el instalador, Vitest + Testing Library para tests.
- Sin fuentes ni assets externos en runtime (debe verse bien offline).
- TypeScript estricto + TSX en todo el proyecto (renderer, servidor local,
  Electron y tests).
- La API comunitaria `https://dbd.tricky.lol/api/characters` se aísla en un
  único adaptador (`extractKillers`); toda suposición sobre su formato vive
  ahí y en un fixture de test.

## Enfoques considerados

- **A. React + Vite + Electron híbrido (elegido).** Un solo código base: la UI
  se desarrolla y prueba en navegador con Vite y se empaqueta dentro de
  Electron. La app Electron levanta un servidor HTTP local que sirve la UI y
  el overlay, de modo que OBS lo usa como fuente Navegador con transparencia
  real. Permite desarrollar en navegador y distribuir instalador de Windows.
- **B. Electron puro.** Solo ventana de escritorio; para OBS dependería de
  captura de ventana (transparencia frágil) o de añadir el mismo servidor
  local. No aporta nada frente a A y complica el desarrollo.
- **C. React + PWA sin Electron.** Instalable desde el navegador, sin
  instalador de escritorio; no cumple "descargar y usar como app".

Descartado Tauri como nota: instalador mucho más ligero, pero añade Rust y el
usuario pidió Electron.

## Decisiones de diseño (cómo se construye)

### Arquitectura

- **Un solo proyecto npm**: `src/` (React + lógica pura), `electron/` (proceso
  principal), `server/` (servidor local compartido), `shared/` (tipos y
  contratos de la API/estado), `scripts/`, `data/`, `test/`.
- **Lenguaje y build**: TypeScript estricto en todas las capas. El renderer
  usa Vite + React TSX; `server/`, `shared/`, `scripts/` y `electron/` se
  compilan con `tsc` a `dist-server/`/`dist-electron/` (o esbuild si el
  builder lo prefiere) para ejecutarse con Node/Electron, y `tsc --noEmit`
  forma parte de la verificación. Los tipos de estado, endpoints y eventos SSE
  se definen una vez en `shared/` y los consumen renderer, servidor y tests.
- **Servidor local (`server/`)**, con `node:http`, sin dependencias extra, es
  la **fuente única de verdad** del estado de la app (lista efectiva,
  ediciones, caché remota y último giro). No se usa `localStorage` como
  almacén: así los datos no dependen del puerto/origen y el overlay en OBS
  (que tiene su propio perfil de navegador) ve exactamente lo mismo que la
  ventana de control.
  - Escucha solo en `127.0.0.1`, puerto `PORT` o 5173; si está ocupado prueba
    el siguiente libre hasta 5183. Electron usa instancia única (si ya hay una
    ventana abierta, la enfoca) para que el puerto sea estable.
  - Sirve `dist/` (build de Vite) y `index.html` (en dev lo hace Vite).
  - Endpoints:
    - `GET /api/killers` → `{ killers, source, savedAt }` con la lista
      efectiva. `source` ∈ `'remote' | 'cache' | 'seed'`.
    - `GET /api/state` → `{ killers, source, savedAt, lastSpin }` (estado
      completo para sincronizar al conectarse).
    - `POST /api/killers/custom` `{ name }` → agrega killer personalizado
      (lo saca de `removed` si estaba).
    - `POST /api/killers/remove` `{ name }` → añade a `removed` y lo quita de
      `custom`.
    - `POST /api/killers/reset` → borra ediciones del usuario.
    - `POST /api/spin` → el servidor elige el ganador con `pickIndex`,
      calcula la rotación objetivo y difunde el evento `spin` por SSE a todos
      los clientes; responde con el ganador y la rotación. **Única ruta de
      giro**.
    - `GET /api/events` → SSE con eventos `state` (cambió la lista o el
      origen) y `spin` (empezó un giro). Reconexión automática en el cliente.
  - Seguridad local: solo `GET`/`HEAD` para estáticos y los POST indicados;
    `Host` debe ser loopback con el puerto correcto; si hay cabecera `Origin`
    en un POST debe coincidir con el origen de la app; sin salir de `dist/` y
    `data/`. Sin token para que la URL de OBS sea estable entre ejecuciones.
- **Electron (`electron/main.js`)**: inicia el servidor local y abre una
  `BrowserWindow` en `http://127.0.0.1:<puerto>/`. Sin Node integration en el
  renderer. La UI muestra la URL actual del overlay con botón de copiar
  (`http://127.0.0.1:<puerto>/?overlay=1`).
- **Modo navegador/desarrollo**: `npm run dev` levanta Vite con un plugin que
  expone los mismos endpoints sobre el mismo módulo de estado/servidor, para
  probar todo (incluido el overlay) sin Electron.
- **Empaquetado**: electron-builder, target NSIS para Windows x64, salida en
  `release/`. Sin firma de código (se documenta el aviso de SmartScreen).

### Datos y estado

- **Persistencia en el servidor**: archivo JSON `state.json` en
  `app.getPath('userData')` cuando corre dentro de Electron, y en
  `.dev-state/state.json` (ignorado por git) en desarrollo. Escritura atómica
  (archivo temporal + rename). Si el archivo no existe o está corrupto se
  arranca con estado por defecto. Esto hace que las ediciones sobrevivan a
  cambios de puerto, a abrir el overlay primero y a cerrar la ventana de
  control.
- **Estado persistido**:
  `{ removed: string[], custom: string[], lastRemote: { killers: string[], savedAt: string } | null, lastSpin: { winner: string, rotation: number } | null }`.
  Nombres normalizados con `trim().toLowerCase()` para `removed`/`custom`.
- **Lista efectiva** = `(remota ∪ custom) − removed`, en el orden de la fuente
  remota, con los personalizados al final y deduplicada sin distinguir
  mayúsculas. Los killers nuevos que aparezcan en la fuente remota entran
  solos al abrir la app sin pisar las ediciones del streamer. Re-agregar un
  killer lo saca de `removed`. "Restaurar lista" borra `removed` y `custom`.
- **Resolución de la lista remota** (en este orden):
  1. Fetch a `https://dbd.tricky.lol/api/characters` con timeout de 8 s,
     validado (ver abajo). Si es válido, se guarda como `lastRemote` con
     `savedAt` y se usa (`source: 'remote'`).
  2. Si falla o es inválido: `lastRemote` persistida (`source: 'cache'`).
  3. Si no hay: `data/killers.json` incluido (`source: 'seed'`).
  La UI nunca sobrescribe una lista válida con una semilla; el estado y su
  origen vienen siempre del servidor. El servidor responde de inmediato con
  `lastRemote` (cache) o la semilla y refresca la fuente remota en segundo
  plano (sin bloquear la primera pintura); al terminar emite `state` por SSE.
- **Validación remota** (misma en runtime y en `npm run fetch:killers`):
  `extractKillers` debe devolver una lista no vacía de strings no vacíos y,
  para la fuente del juego, al menos 20 killers; si no, se trata como fallo.
  La respuesta real actual es un **objeto indexado** con 100 entradas
  (`{ "0": { id, name, role, ... } }`), 45 con `role: "killer"` (p. ej.
  `{"id":"Chuckles","name":"The Trapper","role":"killer"}`); `extractKillers`
  acepta tanto ese objeto indexado como un array de objetos o de strings,
  filtra `role` killer sin distinguir mayúsculas, usa `name`, deduplica,
  recorta y conserva el orden de la fuente.
- **Semilla**: `data/killers.json` versionado `{ updatedAt, source, killers }`;
  `npm run fetch:killers` lo actualiza desde la API (`--dry-run`, `--from
  <archivo>`), con timeout de 10 s; si falla o quedan menos de 20 killers,
  sale con código 1 sin tocar el archivo. Si la API no es alcanzable al
  construir, se escribe a mano la lista conocida de killers como bootstrap.

### Ruleta y giro

- Canvas 2D con `devicePixelRatio`, paleta fija de 6 colores, textos en
  español, tamaño de fuente acotado para 40+ sectores.
- Matemática pura en módulo sin DOM: sectores en sentido horario desde +X,
  puntero fijo arriba en `-π/2`, `pickIndex`, `sectorCenter`,
  `targetRotation(current, winnerIndex, count, extraTurns = 4)`,
  `easeOutCubic`. Animación con `requestAnimationFrame` (~4 s).
- **Un solo camino de giro**: cualquier ventana que quiera girar manda
  `POST /api/spin`; el servidor elige el ganador, calcula la rotación objetivo
  y difunde `spin` por SSE. Control y overlay animan exactamente el mismo
  resultado, aunque el overlay se conecte tarde (al conectar recibe
  `/api/state` con `lastSpin`).
- 0 killers: botón deshabilitado y mensaje "Agrega al menos 2 killers".
  1 killer: permitido, siempre sale ese. Botón deshabilitado mientras gira.
- El resultado se muestra en grande además de en la rueda.

### Overlay y control en OBS

- `/?overlay=1`: `html`/`body` transparentes, oculta panel de gestión, botón y
  contador; muestra solo la rueda y el resultado.
- La rueda se gira desde la ventana de control (app Electron o pestaña normal)
  o, si el streamer lo prefiere, click/barra espaciadora en el propio overlay:
  ambos caminos llaman a `POST /api/spin`, así todo queda sincronizado.
- Los cambios de lista se difunden por SSE; el overlay conectado se alinea con
  `/api/state`.

### UI

- Pantalla principal: rueda centrada, botón grande "GIRAR", resultado en
  grande, contador de killers, panel con:
  - formulario "Agregar killer" (`input` + botón),
  - lista de killers con botón "Quitar" por fila,
  - botón "Restaurar lista",
  - estado: origen de la lista ("N killers · actualizado hace X", "Usando
    última lista guardada" o "Lista incluida"),
  - URL del overlay con botón de copiar.
- Estilo oscuro, tipografía del sistema, textos grandes legibles en stream.

### Tests

- Vitest: lógica pura (`roulette`, `killers`, `extractKillers`), servidor
  local (rutas, merge, fallback, caché, path traversal, validación),
  componentes React clave (panel de gestión, resultado/estado, botón
  deshabilitado en 0 killers).
- Fixture `test/fixtures/characters.json` derivado de la respuesta real
  (killers y survivors).
- Verificación manual: `npm run dev` en navegador, `npm run dev:electron`,
  overlay en OBS o pestaña con `?overlay=1`, `npm run dist` y smoke del
  instalador, `npm run fetch:killers`.

## Lo que queda al builder

- Estructura exacta de archivos y componentes React, nombres de funciones
  internas y estilos concretos.
- Valor del TTL de caché remota en memoria (razonable: 5–10 min); el archivo
  `lastRemote` persistido no caduca.
- Formato exacto de los eventos SSE y nombres de campos internos.
- Elección de versión exacta de React/Vite/Electron y configuración de
  electron-builder.
- Estrategia de pruebas del servidor (levantar en puerto 0) y mocks de red.
