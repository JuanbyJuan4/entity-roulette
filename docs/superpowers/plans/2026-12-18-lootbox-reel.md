# Rediseño lootbox reel con fotos — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar la rueda circular por un reel horizontal tipo apertura de caja (lootbox) que muestra la foto y el nombre de cada killer, con retratos empaquetados para los 45 killers actuales, sin romper la sincronización SSE, el overlay de OBS ni la persistencia. El resultado muestra solo la foto grande y el nombre del killer (sin etiqueta "GANADOR").

**Architecture:** El servidor sigue eligiendo el ganador y difundiendo `SpinEvent` por SSE (ahora sin `rotation`). La UI React reemplaza `Wheel.tsx` por un reel DOM/CSS (`LootReel` + `KillerCard` + `WinnerReveal`) con matemática pura en `src/reel.ts`. Las fotos son assets estáticos en `public/portraits/` + `public/portraits/index.json`, poblados por `scripts/fetch-portraits.ts` desde la wiki de DBD y commiteados al repo.

**Tech Stack:** TypeScript estricto, React + Vite, Electron + electron-builder, Vitest + Testing Library + jsdom, tsx, `node:http`.

**Spec:** `docs/superpowers/specs/2026-12-18-lootbox-reel-design.md` (complementa `docs/superpowers/specs/2026-12-17-ruleta-dbd-design.md`; en conflicto, manda el spec nuevo para la UI/giro).

## Global Constraints

- Windows, Node >= 22. TypeScript estricto en todas las capas; `npm run typecheck` (`tsc --noEmit`) debe pasar.
- Textos de UI y README en español. Sin fuentes ni assets externos en runtime: las fotos viven en `public/portraits/` y se sirven locales; prohibido pedir imágenes a la red en runtime.
- Servidor local solo módulos nativos de Node en `127.0.0.1`, puerto `PORT` o 5173 con fallback hasta 5183; instancia única de Electron.
- Estado persistido en JSON (`userData/state.json` en Electron, `.dev-state/state.json` en dev). **No usar `localStorage`**.
- Lista efectiva = `(remota ∪ custom) − removed`; nombres normalizados `trim().toLowerCase()` (no cambia).
- Un solo camino de giro: `POST /api/spin`; el servidor elige `winnerIndex` y difunde `spin` por SSE; todos los clientes animan el mismo ganador.
- `SpinEvent = { spinId, winner, winnerIndex, durationMs, startedAt }` (sin `rotation`); estados viejos con `rotation` deben seguir cargando.
- Overlay en `/?overlay=1` con `html`/`body` transparentes, URL estable, sin panel/botón/contador/errores visibles; en overlay se gira con clic en el reel o barra espaciadora.
- Con 0 killers: botón deshabilitado y mensaje "Agrega al menos 2 killers"; con 1 killer permitido. Botón deshabilitado mientras gira.
- Paleta oscura DBD: fondo casi negro con viñeta roja, acentos ámbar/dorado `#f0b24a`, texto claro, system-ui. Marcador central dorado con triángulos y brillo.
- `npm run fetch:killers` se mantiene (semilla); nuevo `npm run fetch:portraits`.
- Instalador solo Windows x64 (NSIS), sin firma de código.

## Review Focus

1. **Retratos completos y sin red en runtime:** los 45 killers actuales tienen retrato empaquetado en `public/portraits/` con su entrada en `index.json`; si falta uno o es killer personalizado, la tarjeta muestra placeholder de iniciales sin romper nada y sin hacer peticiones externas. Tests en Task 1 (script, resolución de nombres, reanudación) y Task 3–4 (placeholder/`onError`).
2. **Overlay y llegada tardía:** al abrir/recargar `/?overlay=1` se ve al último ganador (foto + nombre) de forma estática sin repetir la animación; si el evento `spin` llega a mitad, anima solo el tiempo restante; si ya expiró, salta al resultado; nunca aparecen panel, botón, contador, "Cargando…" ni errores. Tests en Task 4.
3. **Guard de giro sin deadlock:** clics/espacio rápidos envían un solo `POST /api/spin`; si el POST tiene éxito pero el evento SSE no llega, el botón se recupera y se puede volver a girar; con 0 killers ni clic ni espacio hacen POST. Tests en Task 4.
4. **Geometría del reel:** para cualquier número de killers (1, 3, 45) la tarjeta ganadora queda centrada bajo el marcador con el offset calculado, y todos los clientes calculan el mismo destino a partir de `winnerIndex` y la lista; cambios de lista durante un giro se difieren hasta que termina. Tests en Task 3 (matemática pura) y Task 4 (App).
5. **Compatibilidad de estado y contrato:** un `state.json` viejo con `lastSpin.rotation` carga sin error y muestra al último ganador; `SpinEvent` sin `rotation` en servicio, API, SSE y UI; tests de servicio/servidor actualizados. Tests en Task 2.

---

## File Structure

- `public/portraits/` — retratos PNG descargados (45 killers) + `public/portraits/index.json` (mapa nombre normalizado → `/portraits/<slug>.png`).
- `scripts/fetch-portraits.ts` — script/CLI que resuelve y descarga retratos desde `deadbydaylight.wiki.gg` y escribe el índice.
- `shared/types.ts` — `SpinEvent` sin `rotation`.
- `shared/roulette.ts` — quedan `pickIndex` y `easeOutCubic`; se eliminan `POINTER_ANGLE`, `sectorCenter`, `targetRotation`.
- `server/service.ts`, `server/store.ts` — sin cálculo/validación de `rotation`; toleran estado viejo.
- `src/reel.ts` — lógica pura del reel (construcción de la cinta, índice objetivo, offset centrado, búsqueda de retrato normalizado).
- `src/components/KillerCard.tsx` — tarjeta con foto o placeholder de iniciales y nombre.
- `src/components/LootReel.tsx` — viewport + cinta animada (`spinTo`, `centerOn`), marcador.
- `src/components/WinnerReveal.tsx` — reveal grande del resultado (solo foto + nombre del killer, sin etiqueta "GANADOR").
- `src/App.tsx`, `src/api.ts`, `src/styles.css` — integración: carga del índice de retratos, estado de giro con `pending` + `spinning`, overlay, panel.
- `src/components/Wheel.tsx` — se elimina.
- `README.md`, `package.json` — script `fetch:portraits`, documentación y nota de proyecto fan.
- Tests: `test/fetch-portraits.test.ts`, `test/roulette.test.ts`, `test/store.test.ts`, `test/service.test.ts`, `test/server.test.ts`, `test/reel.test.ts`, `test/KillerCard.test.tsx`, `test/LootReel.test.tsx`, `test/WinnerReveal.test.tsx`, `test/App.test.tsx`.

---

### Task 1: Retratos empaquetados y script `fetch:portraits`

**Files:**
- Create: `scripts/fetch-portraits.ts`, `test/fetch-portraits.test.ts`, `public/portraits/` (imágenes + `index.json`)
- Modify: `package.json` (script `"fetch:portraits": "tsx scripts/fetch-portraits.ts"`)

**Interfaces:**
- Consumes: `norm` de `shared/killers.ts`.
- Produces `scripts/fetch-portraits.ts`:
  ```ts
  export interface FetchPortraitsOptions {
    seedPath: string;        // data/killers.json
    portraitsDir: string;    // public/portraits
    indexPath: string;       // public/portraits/index.json
    fetchImpl?: typeof fetch;
    log?: (line: string) => void;
    errorLog?: (line: string) => void;
    attempts?: number;       // reintentos ante 429/5xx, default 3
    delayMs?: number;        // pausa entre killers, default 300
    retryDelayMs?: number;   // base de backoff, default 1500
    sleep?: (ms: number) => Promise<void>;
    userAgent?: string;      // default 'RuletaDBD/1.0 (fan stream tool)'
  }
  export interface FetchPortraitsResult {
    downloaded: number; skipped: number; missing: string[];
    index: Record<string, string>;
  }
  export async function runFetchPortraits(options: FetchPortraitsOptions): Promise<FetchPortraitsResult>;
  ```
  CLI: si `import.meta.url === pathToFileURL(process.argv[1]).href`; defaults `data/killers.json`, `public/portraits`, `public/portraits/index.json`; `log/errorLog` de consola; `process.exitCode = index vacío ? 1 : 0`.

**Comportamiento fijado:**
- Lee `killers: string[]` de `seedPath`. Carga `indexPath` existente si es JSON objeto de strings; si no, `{}`.
- `slug(name) = norm(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')` (si queda vacío, `'killer'`). Archivo destino: `<portraitsDir>/<slug>.png`.
- **Reanudación:** si `index[norm(name)]` existe y el archivo correspondiente existe en `portraitsDir`, se salta sin llamar a `fetchImpl` (`skipped++`). Si el archivo `<slug>.png` ya existe en disco aunque no esté en el índice, se agrega al índice sin descargar (`skipped++`).
- **Resolución en la wiki** (con cabecera `User-Agent` en todas las peticiones):
  1. Búsqueda: `GET https://deadbydaylight.wiki.gg/api.php?action=query&list=search&srsearch=${encodeURIComponent(name + ' Portrait')}&srnamespace=6&srlimit=10&format=json`; títulos en `query.search[].title`.
  2. Elegir candidato: título que empiece con `File:K\d+ ` (o `File:T_UI_K\d+ `) y contenga `Portrait` y `.png`, excluyendo los que contengan `Render` o un número de versión tipo `7.1.0`. Si hay varios, el primero. Si no hay candidato → probar una segunda búsqueda con `name + ' portrait'`; si tampoco, marcar `missing` y seguir.
  3. URL: `GET .../api.php?action=query&titles=${encodeURIComponent(title)}&prop=imageinfo&iiprop=url&format=json`; usar `query.pages[*].imageinfo[0].url`.
  4. Descargar la URL; verificar `res.ok` y `content-type` que empiece con `image/`; escribir los bytes en `<portraitsDir>/<slug>.png` (mkdir recursivo); `index[norm(name)] = '/portraits/' + slug + '.png'`; `downloaded++`.
- **Reintentos:** ante 429 o 5xx, hasta `attempts` intentos con espera `retryDelayMs * 2**intento` usando `sleep`; si se agota, cuenta como `missing` (log de error, sin abortar el resto).
- Entre killers, `await sleep(delayMs)` (también tras un fallo).
- Al final escribe `indexPath` con `JSON.stringify(index, null, 2)` ordenado por clave (mkdip dirname recursivo). Errores de lectura de seed → lanza; el CLI los captura, `errorLog` y exit 1.
- Test unitario con `fetchImpl` falso simulando respuestas de búsqueda/imageinfo/imagen, `sleep: vi.fn().mockResolvedValue(undefined)`, dirs temporales (`mkdtemp`): cubre descarga feliz (índice normalizado y archivos), elección de candidato (ignora `Render`/`7.1.0`), reanudación (segunda ejecución no llama `fetchImpl`), reintento tras 429, killer sin retrato → `missing` sin entrada en índice, y seed con `"The Onryō"` → clave `"the onryō"` y slug `the-onryo`.

- [ ] **Step 1: Escribir tests que fallan** en `test/fetch-portraits.test.ts` (los 6 casos del párrafo anterior).
- [ ] **Step 2: Ejecutar y ver fallar** — `npx vitest run test/fetch-portraits.test.ts` falla por módulo inexistente.
- [ ] **Step 3: Implementar** `scripts/fetch-portraits.ts` y añadir el script a `package.json`.
- [ ] **Step 4: Verificar** — `npm test` y `npm run typecheck` en verde.
- [ ] **Step 5: Poblar retratos reales** — ejecutar `npm run fetch:portraits`; comprobar que `public/portraits/index.json` tiene ~45 entradas y que los archivos existen. Si la wiki limita (429), reintentar más tarde (el script reanuda y salta lo ya descargado); si algún killer queda en `missing`, anotarlo en el reporte (la UI usará placeholder). El índice debe tener al menos 40 entradas para dar la tarea por buena.
- [ ] **Step 6: Commit** — `git add scripts/fetch-portraits.ts test/fetch-portraits.test.ts public/portraits package.json package-lock.json && git commit -m "feat: bundle killer portraits with fetch script"`.

---

### Task 2: `SpinEvent` sin rotación y tolerancia a estado viejo

**Files:**
- Modify: `shared/types.ts`, `shared/roulette.ts`, `server/service.ts`, `server/store.ts`
- Test: `test/roulette.test.ts`, `test/store.test.ts`, `test/service.test.ts`, `test/server.test.ts`

**Interfaces:**
- `shared/types.ts`:
  ```ts
  export interface SpinEvent {
    spinId: string; winner: string; winnerIndex: number;
    durationMs: number; startedAt: number;
  }
  ```
- `shared/roulette.ts`: exporta solo `pickIndex(count: number, random?: () => number): number` y `easeOutCubic(t: number): number`.
- `server/store.ts`: `parsePersistedState` valida `lastSpin` con `spinId`/`winner` string y `winnerIndex`/`durationMs`/`startedAt` números finitos (sin `rotation`); ignora campos extra (p. ej. `rotation` de estados viejos).
- `server/service.ts`: `spin()` crea el evento sin `rotation`; se elimina el import/uso de `targetRotation`.

**Tests fijados:**
- `test/roulette.test.ts`: conservar tests de `pickIndex` y `easeOutCubic`; eliminar los de `POINTER_ANGLE`, `sectorCenter`, `targetRotation`.
- `test/store.test.ts`: estado con `lastSpin` nuevo hace roundtrip; estado viejo con `{..., rotation: 10}` se acepta y conserva los campos válidos; `lastSpin` sin `spinId` o con `startedAt` no numérico → `null`.
- `test/service.test.ts`: el `spin` devuelve `SpinEvent` sin propiedad `rotation` (`expect('rotation' in spin).toBe(false)`), mismo `winner`/`winnerIndex`/`durationMs: 4000`/`startedAt`; el segundo giro ya no encadena rotación; evento emitido y `lastSpin` persistido con la nueva forma.
- `test/server.test.ts`: `POST /api/spin` y evento SSE `spin` devuelven el objeto sin `rotation`; resto de asserts (ganador, 409, 1 killer) igual.

- [ ] **Step 1: Actualizar los tests (que fallan)** en los 4 archivos según lo anterior.
- [ ] **Step 2: Ejecutar y ver fallar** — `npx vitest run test/roulette.test.ts test/store.test.ts test/service.test.ts test/server.test.ts`.
- [ ] **Step 3: Implementar** los cambios en `shared/types.ts`, `shared/roulette.ts`, `server/store.ts` y `server/service.ts`.
- [ ] **Step 4: Verificar** — `npm test` y `npm run typecheck` en verde (los tests de `App`/`ManagePanel` todavía deben pasar porque la UI aún no usaba `rotation` del evento; si `App.test.tsx` falla por fixtures con `rotation`, actualizar solo los fixtures de test para quitar la propiedad).
- [ ] **Step 5: Commit** — `git add shared server test && git commit -m "refactor: drop rotation from spin event and accept legacy state"`.

---

### Task 3: Lógica pura del reel y componentes visuales

**Files:**
- Create: `src/reel.ts`, `src/components/KillerCard.tsx`, `src/components/LootReel.tsx`, `src/components/WinnerReveal.tsx`
- Modify: `src/styles.css`
- Test: `test/reel.test.ts`, `test/KillerCard.test.tsx`, `test/LootReel.test.tsx`, `test/WinnerReveal.test.tsx`

**Interfaces:**
- `src/reel.ts` (constantes exportadas `CARD_WIDTH = 112`, `CARD_GAP = 14`):
  ```ts
  export interface ReelCardItem { key: string; killer: string; slot: number }
  export interface ReelLayout { cards: ReelCardItem[]; targetSlot: number; targetOffset: number }
  export function buildReel(killers: string[], winnerIndex: number, viewportWidth: number): ReelLayout;
  export function offsetForSlot(slot: number, viewportWidth: number): number;
  export function portraitFor(portraits: Record<string, string>, name: string): string | null;
  ```
  - `offsetForSlot(slot, viewportWidth) = viewportWidth / 2 - (slot * (CARD_WIDTH + CARD_GAP) + CARD_WIDTH / 2)`.
  - `buildReel`: con `n = killers.length`; si `n === 0` → `{ cards: [], targetSlot: 0, targetOffset: 0 }`. Ciclos `cycles = Math.max(3, Math.ceil(48 / n))`; ciclo objetivo `targetCycle = cycles - 2`; `targetSlot = targetCycle * n + ((winnerIndex % n) + n) % n`; `cards` = `cycles * n` entradas `{ key: `${slot}-${killer}`, killer, slot }`; `targetOffset = offsetForSlot(targetSlot, viewportWidth)`.
  - `portraitFor(portraits, name)`: busca `portraits[norm(name)]` (usar `norm` de `shared/killers.ts`); si no existe o no es string no vacía → `null`.
- `src/components/KillerCard.tsx`:
  ```tsx
  export interface KillerCardProps { name: string; image: string | null; highlight?: boolean }
  export function KillerCard(props: KillerCardProps): JSX.Element;
  ```
  Renderiza `<div className={...}>`: si `image` y no falló la carga (`useState` + `onError` → placeholder), `<img src={image} alt={name} />`; si no, `<div className="killer-card-placeholder" aria-hidden="true">{initials(name)}</div>` con iniciales de hasta 2 palabras en mayúsculas (p. ej. "The Onryō" → "TO"; nombre vacío → "?"); debajo `<span className="killer-card-name">{name}</span>`. Clase `highlight` cuando corresponde.
- `src/components/WinnerReveal.tsx`:
  ```tsx
  export interface WinnerRevealProps { name: string; image: string | null }
  export function WinnerReveal(props: WinnerRevealProps): JSX.Element;
  ```
  Renderiza SOLO la foto grande (`<img alt={name}>` o placeholder de iniciales con `onError`) y `<div className="winner-name">{name}</div>`. Sin etiqueta "GANADOR" ni otro texto.
- `src/components/LootReel.tsx`:
  ```tsx
  export interface LootReelHandle {
    spinTo(winnerIndex: number, durationMs: number, onDone: () => void): void;
    centerOn(winnerIndex: number): void;
  }
  export interface LootReelProps {
    killers: string[];
    portraits: Record<string, string>;
    onClick?: () => void;
  }
  export const LootReel: ForwardRefExoticComponent<LootReelProps & RefAttributes<LootReelHandle>>;
  ```
  - Viewport `<div className="reel-viewport" role="img" aria-label="Ruleta de killers" onClick={onClick}>` con `<div className="reel-strip" style={{ transform: `translate3d(${offset}px, 0, 0)` }}>` y las tarjetas (`KillerCard` con `portraitFor(portraits, killer)`), más el marcador `<div className="reel-marker" />` fuera de la cinta.
  - Mide el ancho real con `useRef`/`ResizeObserver` (o `resize` como fallback) y usa `fallback = 720` si es 0 (jsdom). Reconstruye el layout con `buildReel(killers, currentWinnerIndex ?? 0, viewportWidth)`; en reposo `offset` se centra en el killer `centerOn` o en el primero (slot 0) si no se llamó.
  - `centerOn(winnerIndex)`: cancela animación pendiente, fija `offset = offsetForSlot(winnerIndex % n, viewportWidth)` (o el `targetOffset` de `buildReel` si se prefiere consistente) y lo aplica al estilo.
  - `spinTo(winnerIndex, durationMs, onDone)`: si `durationMs <= 0` o `killers.length === 0`, centra en el ganador y llama `onDone()`; si no, cancela cualquier rAF previo, calcula `layout = buildReel(killers, winnerIndex, viewportWidth)`, parte del offset actual y anima con `requestAnimationFrame` + `easeOutCubic` durante `durationMs` hasta `layout.targetOffset`; al terminar llama `onDone()`. Cancelar (nuevo `spinTo`/`centerOn`/desmontaje) no llama `onDone`.
  - No usar `setInterval`; limpiar rAF y listeners al desmontar.
- `src/styles.css`: añadir estilos del reel y reveal (paleta oscura/viñeta roja/acentos `#f0b24a`, tarjeta 112×148, gap 14, borde dorado, marcador vertical con triángulos y glow, tarjeta ganadora con borde/glow dorado, winner reveal con foto grande ~240px y nombre `clamp(2rem, 5vw, 4rem)`, placeholder con iniciales, fondo transparente en overlay); los estilos viejos de canvas/rueda se pueden dejar hasta Task 4 o podar allí.
- Tests:
  - `test/reel.test.ts`: `offsetForSlot` centra la tarjeta (centro = `slot*stride + CARD_WIDTH/2 + offset === viewportWidth/2`); `buildReel` para `n = 1, 3, 45`: `cards.length >= 48`, el `cards[targetSlot].killer` es `killers[winnerIndex]`, `targetOffset === offsetForSlot(targetSlot, width)`, `n === 0` → layout vacío; `portraitFor` normaliza `"  The Onryō "` → encuentra la clave `"the onryō"`, devuelve `null` si no existe.
  - `test/KillerCard.test.tsx` (`// @vitest-environment jsdom`): con imagen muestra `<img alt={name} src>` y el nombre; sin imagen muestra iniciales ("TO" para "The Onryō", "?" para ""); si la imagen dispara `error` cambia a placeholder.
  - `test/LootReel.test.tsx` (jsdom): renderiza con 3 killers y retratos → aparecen tarjetas con `<img>` y el nombre; `centerOn(1)` deja el `transform` de la cinta en `translate3d(<offsetForSlot(1, 720)>px, 0, 0)`; `spinTo(2, 0, onDone)` centra en el 2 y llama `onDone` una vez; con `requestAnimationFrame` simulado (stub que ejecuta callbacks con timestamps hasta completar) `spinTo(1, 4000, cb)` termina en `targetOffset` y llama `cb`; un segundo `spinTo` cancela el anterior sin llamar su `onDone`.
  - `test/WinnerReveal.test.tsx` (jsdom): muestra `img` con `alt` y `src` y el nombre; NO existe el texto `GANADOR`; sin imagen muestra placeholder de iniciales.

- [ ] **Step 1: Escribir los 4 archivos de test que fallan** con los casos anteriores.
- [ ] **Step 2: Ejecutar y ver fallar** — `npx vitest run test/reel.test.ts test/KillerCard.test.tsx test/LootReel.test.tsx test/WinnerReveal.test.tsx`.
- [ ] **Step 3: Implementar** `src/reel.ts`, `KillerCard.tsx`, `WinnerReveal.tsx`, `LootReel.tsx` y los estilos en `src/styles.css`.
- [ ] **Step 4: Verificar** — `npm test` y `npm run typecheck` en verde.
- [ ] **Step 5: Commit** — `git add src test && git commit -m "feat: lootbox reel components and pure reel math"`.

---

### Task 4: Integración en App, retratos, overlay y guard de giro

**Files:**
- Modify: `src/App.tsx`, `src/api.ts` (si hace falta helper `fetchPortraits`), `src/styles.css`
- Delete: `src/components/Wheel.tsx`
- Test: `test/App.test.tsx`

**Interfaces:**
- Consumes: `LootReel`, `LootReelHandle`, `WinnerReveal`, `portraitFor` de Task 3; `SpinEvent`/`AppSnapshot` de Task 2; `ManagePanel` existente; `fetchSnapshot`, `addCustom`, `removeKiller`, `resetKillers`, `requestSpin`, `subscribeEvents` de `src/api.ts`.
- Añadir en `src/api.ts`: `export async function fetchPortraits(): Promise<Record<string, string>>` que hace `GET /portraits/index.json`; si `!res.ok` o JSON inválido devuelve `{}` (no lanza).

**Comportamiento fijado de `App.tsx`:**
- `overlay = new URLSearchParams(window.location.search).get('overlay') === '1'` (se mantiene el código pre-paint de `index.html`/`main.tsx`). Si `overlay` y `!snapshot` → `return null` (sin "Cargando…" ni fondo). En overlay nunca se renderiza `ManagePanel`, `#spin-btn`, `#pool-count` ni alertas de error; en control sí.
- Al montar: `fetchPortraits()` (set `portraits`, `{}` si falla), `fetchSnapshot()`, `subscribeEvents(...)`.
- Primer snapshot (fetch o evento `state` inicial): `setWheelKillers`/lista actual; si `lastSpin` → `result = lastSpin.winner`, `LootReel.centerOn(índice del ganador en killers, o 0 si no está)`; si no → `result = null`, `centerOn(0)`. No se reproduce animación en carga inicial (overlay recargado muestra al último ganador estático).
- Eventos `state`: actualizar snapshot; si `!spinning` actualizar la lista del reel y, si no hay animación en curso, recentrar (`centerOn` sobre el índice del resultado actual en la lista nueva o 0); si `spinning`, guardar lista pendiente y aplicarla en `onDone`.
- Evento `spin`: `spinning = true`, `result = null` (ocultar reveal anterior durante el giro); `remaining = spin.durationMs - (Date.now() - spin.startedAt)`; si `remaining <= 0` → `centerOn(spin.winnerIndex)` + `result = spin.winner` + `spinning = false`; si no → `reelRef.current.spinTo(spin.winnerIndex, remaining, () => { result = spin.winner; spinning = false; reelKillers = último snapshot.killers; })`.
- `handleSpin`: returns early si `!snapshotRef.current || snapshotRef.current.killers.length === 0 || spinning || spinPendingRef.current`. Marca `spinPendingRef.current = true`; `try { await requestSpin(); } catch (e) { setError(mensaje) } finally { spinPendingRef.current = false; }`. La animación llega por SSE; **no** se depende del SSE para liberar el pending (si el SSE se pierde, el botón se recupera al resolverse el POST). Se dispara con `#spin-btn`, con `Space` (ignorando `input`/`textarea`/`select`/contentEditable/`closest('button')`, `e.repeat`) y, en overlay, con clic en el reel.
- Render principal:
  - `<LootReel ref={reelRef} killers={reelKillers} portraits={portraits} onClick={overlay ? handleSpin : undefined} />`
  - `<div id="result">{result ? <WinnerReveal name={result} image={portraitFor(portraits, result)} /> : (snapshot.killers.length === 0 ? 'Agrega al menos 2 killers' : '')}</div>`
  - Si `!overlay`: `<button id="spin-btn" disabled={spinning || snapshot.killers.length === 0} onClick={handleSpin}>GIRAR</button>`, `<span id="pool-count">{snapshot.killers.length} killers</span>`, `<ManagePanel ... />` (igual que antes, con errores en `#panel-error`). En overlay, el error no se muestra.
  - Botón deshabilitado también mientras `pending` si se quiere reflejar en UI (opcional; el guard ya bloquea).
- Eliminar `src/components/Wheel.tsx` y referencias; podar CSS de la rueda vieja.

**Tests fijados en `test/App.test.tsx`** (mocks de `LootReel` con `forwardRef` y espías `centerOn`/`spinTo`, `FakeEventSource`, `fetch` por URL incluyendo `/portraits/index.json`; snapshot base con 3 killers y `source: 'seed'`):
1. **Carga con último ganador:** snapshot con `lastSpin` (sin `rotation`) → `centerOn(<índice>)` llamado, `#result` muestra el nombre y `<img alt=nombre src="/portraits/...">` (sin texto `GANADOR`); no se llama `spinTo`.
2. **Carga sin último ganador:** `#result` vacío y `centerOn(0)`.
3. **Retratos ausentes:** `/portraits/index.json` falla (404) → `#result` con último ganador muestra placeholder de iniciales, sin romper.
4. **Giro completo por botón:** clic en `GIRAR` → POST `/api/spin` una vez; emitir SSE `spin` `{ spinId:'s1', winner:'The Nurse', winnerIndex:1, durationMs:4000, startedAt: Date.now() }` → botón deshabilitado, `spinTo(1, <=4000, cb)` llamado; invocar `cb()` en `act` → `#result` muestra `The Nurse` con su retrato, botón habilitado.
5. **Barra espaciadora:** `Space` en `window` → POST `/api/spin`; con foco en `<input>` o en un botón del panel → no POST; con 0 killers → no POST.
6. **Doble clic rápido / guard:** dos clics seguidos y `Space` antes de que llegue el SSE → exactamente 1 POST `/api/spin`; tras resolver el POST sin que llegue ningún SSE, un nuevo clic vuelve a hacer POST (recuperación sin deadlock).
7. **SSE tardío/expirado:** `spin` con `startedAt = Date.now() - 5000` y `durationMs: 4000` → sin `spinTo`, `centerOn`/resultado inmediato y botón habilitado; con `startedAt = Date.now() - 1000` → `spinTo` con duración restante `> 0` y `<= 3000`.
8. **Lista diferida durante giro:** iniciar giro; emitir `state` con killers `['A','B']` → el reel sigue con la lista anterior; al completar `onDone` el reel recibe `['A','B']` y el botón se habilita.
9. **0 / 1 killers:** 0 → botón deshabilitado y texto `Agrega al menos 2 killers`; 1 → botón habilitado y sin mensaje.
10. **Overlay (`/?overlay=1`):** clases `overlay` en `html`/`body`; sin `#panel`, sin `GIRAR`, sin `#pool-count`, sin `Cargando…`; `#result` con último ganador visible; clic en el reel dispara POST `/api/spin`; si el POST falla no aparece `role="alert"` en overlay.
11. **Gestión (conservar tests actuales):** agregar/quitar/restaurar siguen llamando a sus endpoints y actualizando snapshot; error de POST se ve en `#panel-error` en modo control.

- [ ] **Step 1: Actualizar/reescribir `test/App.test.tsx`** con los casos 1–11 (adaptando los tests actuales de gestión y overlay).
- [ ] **Step 2: Ejecutar y ver fallar** — `npx vitest run test/App.test.tsx`.
- [ ] **Step 3: Implementar** `fetchPortraits` en `src/api.ts`, reescribir `src/App.tsx`, ajustar `src/styles.css` y eliminar `src/components/Wheel.tsx`.
- [ ] **Step 4: Verificar** — `npm test` y `npm run typecheck` en verde; `npm run build` OK.
- [ ] **Step 5: Verificación manual dev** — con `npm run dev`, abrir `http://127.0.0.1:5173/`: el reel muestra fotos y nombres; GIRAR rueda, frena centrando al ganador y aparece la foto grande + nombre; agregar/quitar/restaurar sigue funcionando; `http://127.0.0.1:5173/?overlay=1` se ve transparente, sin panel ni errores, y girar desde la pestaña normal anima el overlay; recargar el overlay muestra al último ganador sin animar. (Si el servidor dev ya está corriendo en 5173, reutilizarlo; si no, levantarlo y detenerlo al terminar.)
- [ ] **Step 6: Commit** — `git add -A src test && git commit -m "feat: replace wheel with lootbox reel, portraits, overlay and spin guard"`.

---

### Task 5: README, verificación final y build

**Files:**
- Modify: `README.md`
- Verificación: `npm test`, `npm run typecheck`, `npm run build`, `npm run dist` (si el entorno lo permite)

**Contenido del README:**
- Descripción de la UI como reel tipo lootbox con foto y nombre del ganador (en lugar de rueda).
- Tabla de scripts con `npm run fetch:portraits` (descarga retratos desde la wiki y actualiza `public/portraits/index.json`; reanuda si se corta).
- Nota de que los retratos son assets de la wiki/juego empaquetados para uso offline y que el proyecto es fan sin afiliación a Behaviour Interactive; crédito a Dead by Daylight Wiki (`deadbydaylight.wiki.gg`).
- Nota de que si un killer nuevo no tiene retrato todavía, se muestra un placeholder con iniciales hasta correr `fetch:portraits`.
- Resto de instrucciones de OBS/instalador sin cambios (la URL `/?overlay=1` sigue igual).

**Pasos:**
- [ ] **Step 1: Actualizar README.md** con los puntos anteriores.
- [ ] **Step 2: Verificación final** — `npm test` (todo verde), `npm run typecheck`, `npm run build`; comprobar que `dist/portraits/index.json` y las imágenes se copian al build; `npm run dist` si es viable (revisar que se genere el instalador en `release/`); revisar `git status` limpio salvo lo commiteado.
- [ ] **Step 3: Commit** — `git add README.md package.json package-lock.json && git commit -m "docs: update README for lootbox reel and portraits"`.

---

## Self-review notes

- **Cobertura del spec:** reel horizontal + marcador (Task 3), fotos empaquetadas 45 + placeholder (Tasks 1, 3, 4), `SpinEvent` sin rotación y estado viejo tolerado (Task 2), overlay/último ganador/llegada tardía (Task 4), guard sin deadlock (Task 4), README/nota fan (Task 5). El reveal del resultado muestra solo foto + nombre del killer, sin "GANADOR" (Task 3/4).
- **Consistencia de tipos:** `SpinEvent` sin `rotation` definido en Task 2 y consumido por Tasks 3–4; `LootReelHandle` (`spinTo`, `centerOn`) definido en Task 3 y usado por `App` en Task 4; `portraitFor` normaliza con `norm` de Task 2 (sin cambios).
- **Riesgo principal:** la wiki puede limitar descargas (429); el script reintenta, reanuda y la UI tiene placeholder; el criterio de aceptación de Task 1 es ≥ 40 retratos y anotar los faltantes.
