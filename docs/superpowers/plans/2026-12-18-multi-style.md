# Diseños de sorteo seleccionables (Lootbox, Cartas, Tragamonedas) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Añadir un ajuste **Diseño** en **Ajustes** con tres estilos de sorteo —Lootbox (el reel actual, por defecto), Cartas y Tragamonedas— persistido y sincronizado con el overlay, sin romper el sorteo por SSE, los sonidos, el reveal de foto + nombre ni el resto de ajustes.

**Architecture:** `design` viaja en `Settings`/`StoredSettings` y en `AppSnapshot` (servidor + SSE). `App` monta la escena del diseño activo (`LootReel` existente, `CardsStage`, `SlotMachineStage`), todas con el mismo handle `SpinStageHandle` (`spinTo(winner, durationMs, onDone)`, `centerOn(winner)`) y props comunes; los helpers puros de cada estilo viven en `src/cards.ts` y `src/slots.ts`. `LootReel` no cambia de comportamiento.

**Tech Stack:** TypeScript estricto, React + Vite, Vitest + Testing Library + jsdom, servidor local Node, Electron.

**Spec:** `docs/superpowers/specs/2026-12-18-multi-style-design.md` (manda para esta feature; base en `2026-12-18-lootbox-reel-design.md` y `2026-12-17-ruleta-dbd-design.md`).

## Global Constraints

- Windows, Node >= 22. TypeScript estricto + TSX; `npm run typecheck` (`tsc --noEmit`) debe pasar.
- Textos de UI y README en español. Sin fuentes ni assets externos en runtime; retratos locales en `public/portraits/`.
- No usar `localStorage`; el servidor local es la fuente única de verdad. Lista efectiva `(remota ∪ custom) − removed`; nombres normalizados `trim().toLowerCase()`.
- Un solo camino de giro: `POST /api/spin`; el servidor elige `winnerIndex` y difunde `spin` por SSE; todos los clientes animan al mismo ganador.
- `SpinEvent = { spinId, winner, winnerIndex, durationMs, startedAt }` (sin `rotation`).
- Nuevo tipo `SpinDesign = 'reel' | 'cards' | 'slots'`; por defecto `'reel'`. Etiquetas de UI: **Lootbox** (`reel`), **Cartas** (`cards`), **Tragamonedas** (`slots`). Estados viejos sin `design` cargan como `'reel'`.
- El reveal grande (`WinnerReveal`) no cambia: SOLO foto grande + nombre del killer, sin etiqueta "GANADOR".
- Overlay en `/?overlay=1`: `html`/`body` transparentes, sin panel/botones/contador/errores, oculto en reposo hasta que empieza un giro; clic en la escena o barra espaciadora giran; los sonidos suenan solo en el overlay.
- Con 0 killers: botón `Girar` deshabilitado y mensaje "Agrega al menos 2 killers"; 1 killer permitido. Botón deshabilitado mientras gira.
- Cualquier escena: `spinTo(winner, durationMs, onDone)` llama `onDone()` exactamente una vez al terminar (con `durationMs <= 0` salta al resultado y lo llama), un nuevo `spinTo`/`centerOn`/desmontaje cancela sin llamar `onDone`; `onSpeed` se llama por fotograma con velocidad decreciente (`(1 - t) ** 3`) y con `0` al terminar.
- No cambiar la lógica del servidor salvo aceptar/validar `design` en ajustes; no tocar instalador/versión.
- No implementar el estilo Caja (descartado).

## Review Focus

1. **Ajuste persistido y sincronizado:** elegir diseño en Ajustes guarda `{ design }` en `/api/settings`, sobrevive a reinicio/estado viejo (sin `design` → `'reel'`), y ventana y overlay reciben el mismo `settings.design`. Valores inválidos (`'box'`, `''`, números) → 400 en API y `null` → `'reel'` al parsear estado. Tests en Task 1 y Task 4.
2. **Cambio de diseño a mitad de giro:** no desmonta la escena en curso ni deja `spinning` atascado; el cambio se aplica al terminar el giro, y la escena nueva queda centrada en el ganador actual. Tests en Task 4.
3. **Final correcto en cada estilo:** con listas de 1, 3 y 45 killers y con llegada tardía (`durationMs` restante) o evento expirado (`<= 0`), Cartas y Tragamonedas terminan mostrando al ganador correcto; cancelar no llama `onDone` dos veces; `onSpeed` termina en `0`. Tests puros y de componente en Tasks 2–3.
4. **Overlay en los tres diseños:** fondo transparente también en Cartas y Tragamonedas, oculto hasta girar, sin controles/panel, clic en la escena y barra espaciadora disparan `POST /api/spin`, y el sonido del giro sigue funcionando vía `onSpeed`. Tests en Tasks 2–4 y reglas CSS de overlay.
5. **No regresión de Lootbox ni de los demás ajustes:** sin `design` explícito la app monta `LootReel` como antes; `revealSeconds`, `spinSeconds`, `volume`, lista, update y tests existentes siguen verdes (fixtures de tests actualizados con `design`). Tests en Task 1 y Task 4.

---

## File Structure

- `shared/types.ts` — `SpinDesign`, `StoredSettings.design`, `Settings.design`.
- `shared/settings.ts` — `SPIN_DESIGNS`, `DEFAULT_DESIGN`, `isValidDesign`, default/parse/effective de `design`.
- `server/api.ts` — `parseSettingsPatch` acepta `design` validándolo.
- `src/stage.ts` — contrato común `SpinStageHandle` y `SpinStageProps`.
- `src/cards.ts` — constantes/poses/helpers puros de Cartas.
- `src/slots.ts` — constantes/timeline/offsets/helpers puros de Tragamonedas.
- `src/components/CardsStage.tsx` — escena de cartas (abanico de 5, barajado y revelado).
- `src/components/SlotMachineStage.tsx` — escena de tragamonedas (3 carriles, línea de pago).
- `src/components/LootReel.tsx` — sin cambios de comportamiento; `LootReelHandle` puede ser alias de `SpinStageHandle`.
- `src/components/SettingsMenu.tsx` — sección **Diseño** con radios Lootbox/Cartas/Tragamonedas.
- `src/App.tsx` — diseño activo, render condicional de la escena, cambio diferido durante giro, `centerOn` tras cambiar de escena.
- `src/styles.css` — estilos de las escenas nuevas, selector de diseño y transparencia en overlay.
- `README.md` — sección de usuario: ajuste **Diseño** y overlay según el diseño elegido.
- Tests: `test/cards.test.ts`, `test/CardsStage.test.tsx`, `test/slots.test.ts`, `test/SlotMachineStage.test.tsx`, `test/SettingsMenu.test.tsx`, y actualizaciones en `test/store.test.ts`, `test/service.test.ts`, `test/server.test.ts`, `test/App.test.tsx`, `test/AppReelIntegration.test.tsx`.

---

### Task 1: Ajuste `design` en tipos, validación y servidor

**Files:**
- Modify: `shared/types.ts`, `shared/settings.ts`, `server/api.ts`
- Test: `test/store.test.ts`, `test/service.test.ts`, `test/server.test.ts`, `test/App.test.tsx`, `test/AppReelIntegration.test.tsx`

**Interfaces:**
- `shared/types.ts`:
  ```ts
  export type SpinDesign = 'reel' | 'cards' | 'slots';
  // StoredSettings añade: design: SpinDesign | null;
  // Settings añade: design: SpinDesign;
  ```
- `shared/settings.ts`:
  ```ts
  export const SPIN_DESIGNS = ['reel', 'cards', 'slots'] as const;
  export const DEFAULT_DESIGN: SpinDesign = 'reel';
  export function isValidDesign(value: unknown): value is SpinDesign;
  ```
  `defaultStoredSettings()` añade `design: null`. `parseStoredSettings` añade `design: isValidDesign(raw.design) ? raw.design : null`. `effectiveSettings` añade `design: stored.design ?? DEFAULT_DESIGN`.
- `server/api.ts` (`parseSettingsPatch`): si `'design' in value`, validar con `isValidDesign`; inválido → `return null` (el endpoint responde 400 `{ error: 'Ajustes inválidos' }`); válido → `patch.design = value.design`.

**Reglas y tests:**
- Actualizar TODOS los fixtures/expectativas de `settings` existentes en los tests para incluir `design`: `'reel'` en snapshots efectivos (`AppSnapshot.settings`, `Settings`), `null` en `StoredSettings` por defecto/parseado (`defaultStoredSettings`, `parseStoredSettings({})`, persistidos con campos nulos). Buscar `revealSeconds` en `test/` y ajustar cada objeto/expectativa.
- `test/store.test.ts`: `parsePersistedState({}).settings` → `{ revealSeconds: null, spinSeconds: null, volume: null, design: null }`; `parsePersistedState({ settings: { design: 'cards' } }).settings.design === 'cards'`; diseños inválidos (`'box'`, `''`, `3`, `null` no aplica) → `design: null`; roundtrip guardando `design: 'slots'` lo conserva; estado viejo sin propiedad `design` → `design: null`.
- `test/service.test.ts`: snapshot inicial `settings` incluye `design: 'reel'`; `updateSettings({ design: 'cards' })` devuelve snapshot con `design: 'cards'`, emite evento `state` y persiste `settings.design === 'cards'` en disco; estado persistido viejo sin `design` arranca con snapshot `design: 'reel'`.
- `test/server.test.ts`: `POST /api/settings { design: 'slots' }` → 200 y `settings.design === 'slots'`; `GET /api/state`/`/api/killers` incluyen `settings.design`; valores inválidos `{ design: 'box' }`, `{ design: '' }`, `{ design: 3 }` → 400 `{ error: 'Ajustes inválidos' }`; los casos inválidos existentes siguen 400. Actualizar los `settings` esperados en el resto de asserts del archivo.
- `test/App.test.tsx` y `test/AppReelIntegration.test.tsx`: añadir `design: 'reel'` a sus snapshots/expectativas de `settings` (no cambiar comportamiento aún).

- [ ] **Step 1:** Actualizar fixtures/expectativas existentes y escribir los tests nuevos que fallan (store/service/server).
- [ ] **Step 2:** Ejecutar `npx vitest run test/store.test.ts test/service.test.ts test/server.test.ts` y ver fallar por `design` ausente/tipos.
- [ ] **Step 3:** Implementar `shared/types.ts`, `shared/settings.ts` y `server/api.ts`.
- [ ] **Step 4:** Verificar `npm test` y `npm run typecheck` en verde.
- [ ] **Step 5:** Commit — `git add shared server test && git commit -m "feat: add spin design setting to server and shared types"`.

---

### Task 2: Contrato común de escenas y escena **Cartas**

**Files:**
- Create: `src/stage.ts`, `src/cards.ts`, `src/components/CardsStage.tsx`, `test/cards.test.ts`, `test/CardsStage.test.tsx`
- Modify: `src/components/LootReel.tsx` (alias de tipo, sin cambio de comportamiento), `src/styles.css`

**Interfaces:**
- `src/stage.ts`:
  ```ts
  export interface SpinStageHandle {
    spinTo(winner: string, durationMs: number, onDone: () => void): void;
    centerOn(winner: string | null): void;
  }
  export interface SpinStageProps {
    killers: string[];
    portraits: Record<string, string>;
    onClick?: () => void;
    onSpeed?: (speed: number) => void;
  }
  ```
- `src/cards.ts`:
  ```ts
  export const CARD_COUNT = 5;
  export interface CardPose { x: number; rotation: number; scale: number; z: number }
  export const CARD_FAN_POSES: readonly CardPose[];
  export function cardWinnerIndex(killers: string[], winner: string | null): number;
  export function cardFlickerIndex(progress: number, count: number): number;
  export function cardShufflePose(progress: number, slot: number): { dx: number; dy: number; rotate: number };
  ```
  `CARD_FAN_POSES`: 5 poses simétricas; la central (índice 2) es `{ x: 0, rotation: 0, scale: 1, z: 5 }` y las demás `x` ±82/±150, `rotation` ∓9/∓18, `scale .94/.88`, `z` 2/1. `cardWinnerIndex`: `-1` si lista vacía; índice exacto de `winner` si está; si no, `0`. `cardFlickerIndex`: `-1` si `count <= 0`; si no, entero `0..count-1` determinista a partir de `progress` (clamp 0..1). `cardShufflePose`: oscilación amortiguada; en `progress === 1` (y en `0`) `{ dx: 0, dy: 0, rotate: 0 }`.
- `src/components/CardsStage.tsx`:
  ```tsx
  export const CardsStage: ForwardRefExoticComponent<SpinStageProps & RefAttributes<SpinStageHandle>>;
  ```
  - Raíz `<div className="cards-stage" role="img" aria-label="Ruleta de killers" onClick={onClick}>` con 5 `.cards-card` de `CARD_COUNT`/`CARD_FAN_POSES`.
  - **Reposo** (`centerOn(winner)` o inicial): carta central (slot 2) boca arriba con la foto/nombre del killer (`KillerCard` o equivalente con `portraitFor` y fallback de iniciales), borde dorado/glow y clase `is-winner` si hay killer; las otras 4 boca abajo (`.cards-card-back`, sin nombre ni retrato). Lista vacía: 5 cartas boca abajo/estado vacío, sin resaltado.
  - **Giro** (`spinTo(winner, durationMs, onDone)`): cancela animación previa, baraja con `cardShufflePose(progress, slot)` y muestra en la carta central `killers[cardFlickerIndex(progress, n)]` mientras dura; sin resaltado dorado durante el giro; al terminar (`progress >= 1`) se asienta en `winner` boca arriba con resaltado, llama `onSpeed(0)` y `onDone()` una vez. `durationMs <= 0`: salta al resultado y llama `onDone()` una vez. Por fotograma: `onSpeed?.((1 - progress) ** 3)`.
  - Cancelación: `centerOn`, nuevo `spinTo` y desmontaje cancelan rAF y limpian `onDone` sin llamarlo.
  - `src/components/LootReel.tsx`: `export type LootReelHandle = SpinStageHandle;` (importando el tipo) sin tocar su lógica.
- `src/styles.css`: clase `.cards-stage` (ancho `min(100%, 720px)`, alto ~260px, fondo oscuro con viñeta roja, `position: relative`, `cursor: pointer` en overlay o general), `.cards-card` con `position: absolute`, izquierda 50%/arriba 50% y transforms desde poses, `transition` suave en reposo, frente con retrato (`KillerCard` reutilizado) y borde dorado/glow en `.is-winner`, reverso con patrón oscuro y borde dorado tenue. Overlay: `html.overlay .cards-stage { background: transparent; border-color: transparent; box-shadow: none; }`.

**Tests fijados:**
- `test/cards.test.ts`: `CARD_COUNT === 5` y `CARD_FAN_POSES.length === 5`; pose central `x=0, rotation=0, scale=1` y `z` máximo; `cardWinnerIndex(['A','B'], 'B') === 1`, `'X'` → `0`, `null` → `0`, `[]` → `-1`; `cardFlickerIndex(p, 3/45)` está en `0..count-1` para `p` en `[0, .25, .5, .75, 1]` y devuelve `-1` con `count 0`; `cardShufflePose(1, s)` y `(0, s)` son `{ dx: 0, dy: 0, rotate: 0 }` para todos los slots; en `p = 0.5` hay algún valor distinto de 0 y finito.
- `test/CardsStage.test.tsx` (`// @vitest-environment jsdom`, patrón de rAF simulado de `test/LootReel.test.tsx`):
  - Reposo con `killers=['The Trapper','The Nurse','The Shape']` y `centerOn('The Nurse')`: hay 5 `.cards-card`, solo la central muestra el nombre/retrato de The Nurse, las laterales son reversos sin `<img alt>` de killers; la central tiene `is-winner`.
  - `spinTo('The Shape', 0, done)`: llama `done` una sola vez y la central queda boca arriba con The Shape.
  - `spinTo('The Shape', 4000, done)` con rAF simulado: durante el giro no hay `is-winner`; `onSpeed` se llama con valores decrecientes y termina con `0`; `done` se llama una vez; al final la central muestra The Shape con `is-winner` y `img alt="The Shape"`.
  - `centerOn('The Trapper')` a mitad de giro cancela y no llama `done`; `spinTo` nuevo cancela el anterior sin llamar su `done`.
  - `onClick` en la raíz llama al callback; lista vacía no muestra `is-winner` y `spinTo` con lista vacía llama `done` una vez.
  - `portraitFor`/placeholder: sin retrato aparece placeholder de iniciales.

- [ ] **Step 1:** Escribir `test/cards.test.ts` y `test/CardsStage.test.tsx` (fallan por módulos inexistentes).
- [ ] **Step 2:** Implementar `src/stage.ts`, `src/cards.ts`, `src/components/CardsStage.tsx`, alias en `LootReel.tsx` y estilos en `src/styles.css`.
- [ ] **Step 3:** Verificar `npx vitest run test/cards.test.ts test/CardsStage.test.tsx test/LootReel.test.tsx` y luego `npm test` + `npm run typecheck` en verde.
- [ ] **Step 4:** Commit — `git add src test/cards.test.ts test/CardsStage.test.tsx && git commit -m "feat: add cards spin stage"`.

---

### Task 3: Escena **Tragamonedas**

**Files:**
- Create: `src/slots.ts`, `src/components/SlotMachineStage.tsx`, `test/slots.test.ts`, `test/SlotMachineStage.test.tsx`
- Modify: `src/styles.css`

**Interfaces:**
- `src/slots.ts`:
  ```ts
  export const SLOT_REEL_COUNT = 3;
  export const SLOT_STOP_FRACTIONS: readonly [number, number, number] = [0.55, 0.78, 1];
  export const SLOT_CELL_HEIGHT = 84;
  export const SLOT_CELL_GAP = 8;
  export const SLOT_MIN_TRAVEL = 18;
  export interface SlotCell { key: string; killer: string; slot: number }
  export interface SlotReelLayout { cells: SlotCell[]; restSlot: number; restOffset: number }
  export function slotOffsetForCell(slot: number, viewportHeight: number): number;
  export function buildSlotReels(killers: string[], winnerIndex: number, viewportHeight: number): SlotReelLayout;
  export function slotSpinTarget(currentSlot: number, winnerIndex: number, n: number): number;
  export function slotReelProgress(progress: number, reelIndex: number): number;
  ```
  - `slotOffsetForCell(slot, viewportHeight) = viewportHeight / 2 - (slot * (SLOT_CELL_HEIGHT + SLOT_CELL_GAP) + SLOT_CELL_HEIGHT / 2)`.
  - `buildSlotReels`: `n === 0` → `{ cells: [], restSlot: 0, restOffset: 0 }`; `cycles = Math.max(2, Math.ceil(12 / n))`; `spinCycles = Math.ceil((SLOT_MIN_TRAVEL + n + 4) / n)`; `targetCycle = cycles - 2`; `restSlot = targetCycle * n + normalizado(winnerIndex)`; `cells` = `(cycles + spinCycles) * n` entradas `{ key: `${slot}-${killer}`, killer, slot }`; `restOffset = slotOffsetForCell(restSlot, viewportHeight)`.
  - `slotSpinTarget(currentSlot, winnerIndex, n)`: primer slot del ganador con `slot >= currentSlot + SLOT_MIN_TRAVEL` (fórmula análoga a `spinTargetSlot` de `src/reel.ts`).
  - `slotReelProgress(progress, reelIndex)`: `clamp(progress, 0, 1) / SLOT_STOP_FRACTIONS[reelIndex]` clampeado a 1 y pasado por `easeOutQuart`; `0` en `progress 0`, `1` en/después de la fracción de parada; monótona; el carril 0 llega a 1 antes que el 1 y el 2.
- `src/components/SlotMachineStage.tsx`:
  ```tsx
  export const SlotMachineStage: ForwardRefExoticComponent<SpinStageProps & RefAttributes<SpinStageHandle>>;
  ```
  - Raíz `<div className="slot-stage" role="img" aria-label="Ruleta de killers" onClick={onClick}>`; dentro `.slot-machine` con 3 `.slot-reel` (uno por `SLOT_REEL_COUNT`), cada uno con `.slot-strip` posicionado con `transform: translateY(<offset>px)` y celdas `.slot-cell` (cada celda muestra el retrato del killer con `portraitFor` o placeholder; puede reutilizar `KillerCard` o una celda ligera; alto `SLOT_CELL_HEIGHT` y gap `SLOT_CELL_GAP`), más la línea de pago `.slot-payline` superpuesta en el centro.
  - **Reposo** (`centerOn(winner)` o inicial): los 3 carriles alineados en el ganador (o primero si no está / `winner` null) con `offset = restOffset`; las celdas centrales de los 3 carriles muestran al ganador y el carril/escena lleva `is-winner` + línea de pago encendida. Lista vacía: sin celdas, sin `is-winner`.
  - **Giro** (`spinTo(winner, durationMs, onDone)`): cancela animación previa; cada carril parte de su slot actual (mínimo `SLOT_MIN_TRAVEL` celdas por delante) hacia el ganador con `slotSpinTarget`; por fotograma calcula `t = elapsed / durationMs`, llama `onSpeed?.((1 - t) ** 3)` y anima cada carril `offset = from + (target - from) * slotReelProgress(t, reelIndex)` (los 3 comparten layout/destino; pueden partir de offsets ligeramente distintos por carril para variedad visual). Al `t >= 1`: los 3 carriles quedan en el ganador, se enciende `is-winner`, `onSpeed(0)`, y `onDone()` una vez. `durationMs <= 0`: snap al ganador y `onDone()` una vez. Sin resaltado `is-winner` durante el giro.
  - Cancelación (`centerOn`, nuevo `spinTo`, desmontaje): cancela rAF, limpia `onDone` sin llamarlo.
  - `onSpeed` termina en `0`; `durationMs` restante en llegadas tardías se respeta igual que en LootReel.
- `src/styles.css`: `.slot-stage` (ancho `min(100%, 720px)`), `.slot-machine` marco oscuro con borde/detalles dorados, 3 columnas `.slot-reel` (`overflow: hidden`, alto ~180–200px, ancho fijo ~112px), `.slot-strip` absoluto, `.slot-cell` de `84px` de alto con imagen/placeholder y gap `8px`, `.slot-payline` línea dorada centrada con rombos y glow cuando la escena está en reposo con ganador; overlay: `html.overlay .slot-stage { background: transparent; border-color: transparent; box-shadow: none; }` (los carriles pueden conservar su marco oscuro como parte del diseño de máquina, o atenuarlo; el fondo de la escena no debe tapar el stream).

**Tests fijados:**
- `test/slots.test.ts`: `SLOT_REEL_COUNT === 3`, `SLOT_STOP_FRACTIONS` `[0.55, 0.78, 1]`; `slotOffsetForCell` centra la celda `slot*stride + alto/2 + offset === alto/2`; `buildSlotReels` para `n = 1, 3, 45` y `winnerIndex` 0/último: `cells.length === (cycles + spinCycles) * n`, `cells[restSlot].killer === killers[winnerIndex]`, `restOffset === slotOffsetForCell(restSlot, viewportHeight)`; `n = 0` → layout vacío; `slotSpinTarget` devuelve un slot del ganador `>= actual + SLOT_MIN_TRAVEL` y `mod n` correcto; `slotReelProgress`: `0` en 0, `1` en y después de la fracción de parada, monótona, y en `progress = 0.6` el carril 0 ya está en 1 mientras el carril 2 sigue `< 1`.
- `test/SlotMachineStage.test.tsx` (jsdom, rAF simulado):
  - Reposo con `centerOn('The Nurse')`: hay 3 `.slot-reel`; las celdas centrales de los 3 carriles muestran `alt="The Nurse"` (o nombre) y la escena tiene `is-winner`/línea de pago encendida.
  - `spinTo('The Shape', 0, done)`: llama `done` una sola vez y los 3 carriles quedan en The Shape.
  - `spinTo('The Shape', 4000, done)` con rAF simulado: durante el giro no hay `is-winner`; `onSpeed` decreciente y termina en `0`; `done` una vez; al final los 3 carriles muestran The Shape con `is-winner`.
  - `centerOn('The Trapper')` a mitad cancela sin llamar `done`; un `spinTo` nuevo cancela el anterior sin llamar su `done`.
  - `onClick` en la raíz llama al callback; lista vacía sin `is-winner` y `spinTo` con lista vacía llama `done` una vez; sin retrato aparece placeholder de iniciales.

- [ ] **Step 1:** Escribir `test/slots.test.ts` y `test/SlotMachineStage.test.tsx` (fallan por módulos inexistentes).
- [ ] **Step 2:** Implementar `src/slots.ts`, `src/components/SlotMachineStage.tsx` y estilos en `src/styles.css`.
- [ ] **Step 3:** Verificar `npx vitest run test/slots.test.ts test/SlotMachineStage.test.tsx`, luego `npm test` + `npm run typecheck` en verde.
- [ ] **Step 4:** Commit — `git add src test/slots.test.ts test/SlotMachineStage.test.tsx && git commit -m "feat: add slot machine spin stage"`.

---

### Task 4: Selector **Diseño** en Ajustes e integración en App

**Files:**
- Modify: `src/components/SettingsMenu.tsx`, `src/App.tsx`, `src/styles.css`
- Test: `test/SettingsMenu.test.tsx` (nuevo), `test/App.test.tsx`

**Interfaces:**
- `SettingsMenu.tsx`: nueva sección al inicio de `.menu-body` (antes de "Overlay de OBS"):
  ```tsx
  <section className="menu-section design-section" aria-labelledby={`${titleId}-design`}>
    <h3 id={`${titleId}-design`}>Diseño</h3>
    <fieldset className="design-field">
      <legend>Diseño del sorteo</legend>
      {/* role/radios: name="design", valores 'reel' | 'cards' | 'slots' */}
    </fieldset>
    <p className="hint">Elige cómo se ve el sorteo en la ventana y en el overlay.</p>
  </section>
  ```
  Tres `<label>` con `<input type="radio" name="design" value="reel|carts|slots" checked={snapshot.settings.design === value} onChange={() => onSettings({ design: value })} />` y textos exactos **Lootbox**, **Cartas**, **Tragamonedas** (mismo patrón visual `segmented`/`segment` que `Tiempo visible del ganador`). No añadir props nuevas a `SettingsMenu`.
- `App.tsx`:
  - Importar `CardsStage`, `SlotMachineStage`, `type SpinStageHandle` de `./stage`, `DEFAULT_DESIGN` de `../shared/settings`, `type SpinDesign` de `../shared/types`.
  - `const desiredDesign = snapshot?.settings.design ?? DEFAULT_DESIGN;`
  - `const [activeDesign, setActiveDesign] = useState<SpinDesign>(DEFAULT_DESIGN);`
  - Efecto:
    ```ts
    useEffect(() => {
      if (!spinning && !spinningRef.current) setActiveDesign(desiredDesign);
    }, [desiredDesign, spinning]);
    ```
    (si el ajuste cambia durante un giro, la escena actual sigue hasta `onDone`; entonces se aplica el diseño nuevo).
  - `reelRef` tipado como `useRef<SpinStageHandle | null>(null)` (keep name to minimize diff); `LootReelHandle` es alias de `SpinStageHandle`.
  - Render condicional de la escena con props comunes `{ killers: reelKillers, portraits, onClick: overlay ? () => void handleSpin() : undefined, onSpeed: overlay ? handleSpeed : undefined }`:
    - `activeDesign === 'cards'` → `<CardsStage ref={reelRef} {...props} />`
    - `activeDesign === 'slots'` → `<SlotMachineStage ref={reelRef} {...props} />`
    - si no → `<LootReel ref={reelRef} {...props} />`
  - Efecto de centrado existente (`centerOn(winner)` / `centerOn(null)`) debe incluir `activeDesign` en sus dependencias para que al montar la escena nueva tras un cambio de diseño se llame `centerOn` con el ganador actual. Mantener `spinning`, `reelKillers`, `result`, `snapshot` como dependencias.
  - `src/styles.css`: estilos del selector de diseño (reutilizar `.segmented/.segment`; si hace falta, `.design-field` similar a `.reveal-field`).
- Tests:
  - `test/SettingsMenu.test.tsx` (`// @vitest-environment jsdom`): renderizar `SettingsMenu` con `open` y snapshot base (`design: 'reel'`); el grupo/radios **Lootbox**, **Cartas** y **Tragamonedas** existen y Lootbox está marcado; el texto de ayuda "Elige cómo se ve el sorteo en la ventana y en el overlay." está; clic en **Cartas** llama `onSettings({ design: 'cards' })`; clic en **Tragamonedas** llama `onSettings({ design: 'slots' })`; con snapshot `design: 'cards'` el radio Cartas está marcado; el resto de secciones (Overlay de OBS, Giro, Killers) siguen presentes.
  - `test/App.test.tsx`: añadir mocks de `CardsStage` y `SlotMachineStage` (forwardRef con espías `cardsSpies`/`slotsSpies` para `centerOn`/`spinTo`, root con `data-testid="cards-stage"`/`"slot-stage"` y botón interno `data-testid="cards-click"`/`"slots-click"` cuando reciben `onClick`). Mantener los tests existentes de Lootbox (con `design: 'reel'`).
    - **Por defecto Lootbox:** snapshot con `design: 'reel'` → aparece `data-testid="reel"`, no cards ni slots.
    - **Diseño guardado Cartas/Tragamonedas:** snapshot con `design: 'cards'` → aparece `cards-stage` y no `reel`/`slot-stage`; se llama `cardsSpies.centerOn(winner)` tras cargar (si hay `lastSpin`/resultado). Ídem `design: 'slots'` → `slot-stage`, `slotsSpies.centerOn`.
    - **Giro en cada diseño:** equivalente al test de giro existente pero con snapshot `design: 'cards'` (SSE `spin` → `cardsSpies.spinTo(winner, ≤remaining, cb)`; invocar `cb` → `#result` muestra `WinnerReveal` con el ganador y botón habilitado) y `design: 'slots'` (igual con `slotsSpies`).
    - **Cambio desde Ajustes:** abrir Ajustes, pulsar radio **Cartas** → `fetch` POST `/api/settings` con body `JSON.stringify({ design: 'cards' })`; con respuesta del mock devolviendo snapshot con `design: 'cards'`, se monta `cards-stage`. Pulsar **Tragamonedas** → body `{"design":"slots"}`.
    - **Cambio por SSE en reposo:** emitir evento `state` con `design: 'slots'` → se desmonta `reel` y aparece `slot-stage` con `slotsSpies.centerOn(ganador actual)`.
    - **Cambio a mitad de giro diferido:** con diseño `reel`, iniciar giro (`spin` SSE captura `onDone`); emitir `state` con `design: 'cards'`; mientras el giro sigue, `reel` sigue presente y `cards-stage` ausente; invocar el `onDone` capturado → tras `act`/`waitFor`, aparece `cards-stage`, desaparece `reel`, `spinning` termina (botón habilitado) y `cardsSpies.centerOn(winner)` se llama.
    - **Overlay con cada diseño:** `/?overlay=1` + snapshot `design: 'cards'` (y `'slots'`): sin `#panel` ni botones de control; clic en `cards-click`/`slots-click` dispara `POST /api/spin`; el resto de reglas de overlay (sin errores, transparente/oculto) se mantiene.
    - Ajustar el helper `mockFetch` si hace falta para devolver el snapshot con el `design` actualizado en POST `/api/settings` (como ya hace con otros ajustes).

- [ ] **Step 1:** Escribir `test/SettingsMenu.test.tsx` y actualizar `test/App.test.tsx` con los casos nuevos (fallan).
- [ ] **Step 2:** Implementar el selector en `SettingsMenu.tsx`, la integración en `App.tsx` y estilos del selector en `src/styles.css`.
- [ ] **Step 3:** Verificar `npx vitest run test/SettingsMenu.test.tsx test/App.test.tsx`, luego `npm test` + `npm run typecheck` en verde.
- [ ] **Step 4:** Commit — `git add src test/SettingsMenu.test.tsx test/App.test.tsx && git commit -m "feat: design selector and multi-style integration in app"`.

---

### Task 5: README de usuario y verificación final

**Files:**
- Modify: `README.md`
- Verificación: `npm test`, `npm run typecheck`, `npm run build`

**Contenido del README (enfoque usuario, sin instrucciones de desarrollador):**
- Intro: mencionar que el sorteo se puede ver con tres diseños: **Lootbox**, **Cartas** y **Tragamonedas** (el sorteo y el resultado con foto + nombre son iguales).
- En **Menú Ajustes**: añadir al inicio de la lista:
  - **Diseño:** elige entre **Lootbox** (reel tipo apertura de caja), **Cartas** y **Tragamonedas**. El diseño se usa a la vez en la ventana y en el overlay y se guarda con tus ajustes.
- En **Overlay para OBS**: cambiar las menciones específicas de "el reel" por "la escena del diseño elegido" / "el sorteo": al empezar un giro aparece la escena y el ganador debajo; en reposo no se muestra nada; girar desde el overlay haciendo clic en la escena o con la barra espaciadora; el overlay usa el mismo diseño elegido en **Ajustes**.
- Resto de secciones (descarga, actualizaciones, killers, créditos, sonidos) sin cambios y sin comandos npm.

**Pasos:**
- [ ] **Step 1:** Actualizar `README.md` con los puntos anteriores y revisar que no queden menciones que digan que el overlay siempre es un reel.
- [ ] **Step 2:** Verificación final: `npm test` (todo verde), `npm run typecheck`, `npm run build` (OK; `dist/portraits/` sigue copiándose); `git status` limpio salvo lo commiteado.
- [ ] **Step 3:** Commit — `git add README.md && git commit -m "docs: document spin design options in user README"`.

---

## Self-review notes

- **Cobertura del spec:** ajuste Diseño persistido y sincronizado (Tasks 1 y 4), etiquetas Lootbox/Cartas/Tragamonedas (Task 4), escena Cartas con abanico de 5 y animación (Task 2), Tragamonedas de 3 carriles con línea de pago y paradas escalonadas (Task 3), transparencia/overlay en los 3 estilos (Tasks 2–4), cambio diferido a mitad de giro (Task 4), reveal solo foto + nombre sin cambios (sin tareas que lo toquen), README de usuario (Task 5). Caja queda fuera.
- **Consistencia de tipos:** `SpinDesign`/`DEFAULT_DESIGN`/`isValidDesign` definidos en Task 1 y consumidos en Task 4; `SpinStageHandle`/`SpinStageProps` definidos en Task 2, usados por `CardsStage` (Task 2), `SlotMachineStage` (Task 3), alias `LootReelHandle` (Task 2) y `App` (Task 4); `LootReel`, `CardsStage` y `SlotMachineStage` comparten handle y props; `settings.design` viaja en `AppSnapshot`.
- **Compatibilidad:** valores por defecto `'reel'` y fixtures actualizados en Task 1 evitan romper el comportamiento actual; `LootReel` no cambia de lógica.
