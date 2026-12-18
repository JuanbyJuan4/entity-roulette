# Ruleta de killers para Dead by Daylight (React + Vite + Electron) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App de escritorio (Electron) y web local con una ruleta animada que elige un killer aleatorio de Dead by Daylight, lista obtenida automáticamente de `dbd.tricky.lol` con fallback a última lista guardada/semilla, editable y persistente, y overlay transparente usable como fuente "Navegador" en OBS.

**Architecture:** Un solo proyecto npm TypeScript. El servidor local (`server/`, `node:http`) es la fuente única de verdad: sirve `dist/`, resuelve la lista remota (fetch en segundo plano, sin bloquear la primera pintura), persiste el estado en JSON, expone `/api/*` y difunde cambios/giros por SSE. La UI React (`src/`) solo consume esa API. Electron (`electron/main.ts`) levanta el servidor en loopback y abre la ventana; Vite monta el mismo handler `/api/*` en desarrollo.

**Tech Stack:** TypeScript estricto, React + Vite, Electron + electron-builder (NSIS x64), Vitest + Testing Library + jsdom, esbuild (bundle del main), tsx (script de fetch), `node:http`/`node:fs`/`node:path`.

**Spec:** `docs/superpowers/specs/2026-12-17-ruleta-dbd-design.md`

## Global Constraints

- Windows, Node >= 22.
- TypeScript estricto + TSX en todas las capas (renderer, servidor, Electron, scripts, tests); `npm run typecheck` (`tsc --noEmit`) debe pasar.
- Textos de UI y README en español. Sin fuentes ni assets externos en runtime.
- Servidor local solo con módulos nativos de Node, escucha en `127.0.0.1`; puerto `PORT` o 5173 con fallback hasta 5183; instancia única de Electron.
- Estado persistido en JSON: `userData/state.json` en Electron, `.dev-state/state.json` (ignorado por git) en desarrollo. **No usar `localStorage`**.
- Lista efectiva = `(remota ∪ custom) − removed`; nombres normalizados `trim().toLowerCase()`.
- Fuente `https://dbd.tricky.lol/api/characters` aislada en `extractKillers`; mínimo 20 killers (`MIN_KILLERS`); respuesta inválida = fallo (nunca reemplaza una lista válida).
- `npm run fetch:killers` soporta `--dry-run` y `--from <archivo>`, timeout 10 s, sale con código 1 sin tocar `data/killers.json` si falla o quedan < 20.
- Overlay en `/?overlay=1` con `html`/`body` transparentes; URL de OBS estable (sin token).
- Instalador solo Windows x64 (NSIS), sin firma de código.
- Un solo camino de giro: `POST /api/spin`; el servidor elige ganador y rotación y difunde `spin` por SSE.

## Review Focus

1. **Sin internet en el primer arranque:** la ruleta debe pintar de inmediato con la semilla/última lista (sin esperar el timeout de 8 s) y actualizarse sola si la API responde después. Tests: Task 4 (`init` no espera red) y Task 5 (`GET /api/killers` responde con fetch pendiente).
2. **Overlay abierto tarde o a mitad de giro:** debe alinearse con `lastSpin` (rotación final + ganador) sin quedarse girando ni mostrar otro killer. Tests: Task 6 (App con `startedAt` antiguo y snapshot inicial con `lastSpin`).
3. **Nombres con Unicode/espacios/mayúsculas ("The Onryō", "  the onryō "):** agregar/quitar/deduplicar debe coincidir normalizado. Tests: Task 2.
4. **Cambio de puerto/reinicio:** las ediciones y la última lista remota sobreviven en `state.json`, sin depender del origen. Tests: Task 4 (reinicio) y Task 5 (mismo `stateFile`, servidor nuevo en otro puerto).
5. **Seguridad loopback y overlay limpio:** `Host`/`Origin` ajenos rechazados en `/api/*`, path traversal bloqueado, y en overlay no aparecen panel/botón/contador ni fondo. Tests: Task 5 y Task 7.

---

## File Structure

- `shared/types.ts` — contratos: `KillerEdits`, `LastRemote`, `SpinEvent`, `PersistedState`, `KillerSource`, `AppSnapshot`, `AppEvent`, `SeedFile`, `SeedData`.
- `shared/roulette.ts` — matemática pura de la ruleta (`POINTER_ANGLE`, `pickIndex`, `sectorCenter`, `targetRotation`, `easeOutCubic`).
- `shared/killers.ts` — ediciones y lista efectiva (`norm`, `effectiveKillers`, `addCustomEdits`, `removeKillerEdits`, `resetEdits`).
- `shared/killers-source.ts` — `KILLERS_SOURCE_URL`, `MIN_KILLERS`, `extractKillers`, `isValidRemoteKillers`.
- `server/store.ts` — persistencia JSON y carga de semilla.
- `server/service.ts` — `KillerService`: resolución remota/cache/seed, ediciones, giro, eventos.
- `server/port.ts` — `listenWithFallback`.
- `server/static.ts` — estáticos seguros de `dist/`.
- `server/api.ts` — handler `/api/*` (JSON, SSE, seguridad).
- `server/app-server.ts` — `createAppServer` (une servicio + estáticos + API).
- `electron/main.ts` — ventana Electron, instancia única, arranque del servidor.
- `scripts/fetch-killers.ts` — script/CLI de actualización de semilla.
- `scripts/build-node.mjs` — bundle esbuild del main de Electron.
- `src/main.tsx`, `src/App.tsx`, `src/api.ts`, `src/format.ts`, `src/styles.css`.
- `src/components/Wheel.tsx` — canvas + animación.
- `src/components/ManagePanel.tsx` — gestión de lista, estado y URL de OBS.
- `data/killers.json` — semilla versionada.
- `test/` — `roulette.test.ts`, `killers.test.ts`, `killers-source.test.ts`, `fetch-killers.test.ts`, `store.test.ts`, `service.test.ts`, `port.test.ts`, `server.test.ts`, `App.test.tsx`, `ManagePanel.test.tsx`, `fixtures/characters.json`.
- `docs/superpowers/...` — spec y este plan.

---

### Task 1: Scaffolding, tipos compartidos y matemática de la ruleta

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `index.html`, `src/main.tsx`, `src/styles.css`, `shared/types.ts`, `shared/roulette.ts`
- Test: `test/roulette.test.ts`

**Interfaces:**
- Produces `shared/types.ts`:
  ```ts
  export interface KillerEdits { removed: string[]; custom: string[] }
  export interface LastRemote { killers: string[]; savedAt: string }
  export interface SpinEvent {
    spinId: string; winner: string; winnerIndex: number;
    rotation: number; durationMs: number; startedAt: number;
  }
  export interface PersistedState {
    edits: KillerEdits; lastRemote: LastRemote | null; lastSpin: SpinEvent | null;
  }
  export type KillerSource = 'remote' | 'cache' | 'seed';
  export interface AppSnapshot {
    killers: string[]; source: KillerSource;
    savedAt: string | null; lastSpin: SpinEvent | null;
  }
  export type AppEvent =
    | { type: 'state'; snapshot: AppSnapshot }
    | { type: 'spin'; spin: SpinEvent };
  export interface SeedFile { updatedAt: string; source: string; killers: string[] }
  export interface SeedData { killers: string[]; updatedAt: string | null }
  ```
- Produces `shared/roulette.ts`:
  ```ts
  export const POINTER_ANGLE = -Math.PI / 2;
  export function pickIndex(count: number, random?: () => number): number;
  export function sectorCenter(index: number, count: number): number;
  export function targetRotation(current: number, winnerIndex: number, count: number, extraTurns?: number): number;
  export function easeOutCubic(t: number): number;
  ```
  `pickIndex`: `count <= 0` → `-1`; si no, `Math.floor(random() * count)` (default `Math.random`).
  `sectorCenter`: `(index + 0.5) * (2 * Math.PI / count)`.
  `targetRotation`: `raw = POINTER_ANGLE - sectorCenter(winnerIndex, count)`; `turns = Math.ceil((current + extraTurns * 2π - raw) / (2π))`; devuelve `raw + turns * 2π` (`extraTurns` default 4).
  `easeOutCubic`: `1 - (1 - t) ** 3`.

- [ ] **Step 1: Inicializar el proyecto**

`git init`. `package.json`: `"name": "ruleta-dbd"`, `"version": "1.0.0"`, `"private": true`, `"type": "module"`, `"description": "Ruleta de killers de Dead by Daylight para streams"`. Dependencias: `react`, `react-dom`; devDependencies: `typescript`, `vite`, `@vitejs/plugin-react`, `electron`, `electron-builder`, `concurrently`, `wait-on`, `cross-env`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@types/react`, `@types/react-dom`, `@types/node`, `tsx`, `esbuild`. Scripts: `"dev": "vite"`, `"typecheck": "tsc --noEmit"`, `"test": "vitest run"`. Instalar con `npm install`.

`tsconfig.json`: `target ES2022`, `lib ["ES2022","DOM","DOM.Iterable"]`, `module ESNext`, `moduleResolution bundler`, `jsx react-jsx`, `strict true`, `noEmit true`, `skipLibCheck true`, `esModuleInterop true`, `types ["node","vite/client"]`, `include ["src","server","shared","electron","scripts","test","vite.config.ts"]`.

`vite.config.ts`: `defineConfig` de `vitest/config` con `plugins: [react()]`, `server: { host: '127.0.0.1', port: 5173, strictPort: true }`, `test: { include: ['test/**/*.test.{ts,tsx}'], environment: 'node' }`.

`.gitignore`: `node_modules/`, `dist/`, `dist-electron/`, `release/`, `.dev-state/`, `coverage/`.
`index.html`: `lang="es"`, `<title>Ruleta DBD</title>`, `<div id="root"></div>`, `<script type="module" src="/src/main.tsx"></script>`.
`src/main.tsx`: monta `<App />` desde `./App` (crear `src/App.tsx` mínimo que devuelva `<div>Ruleta DBD</div>` por ahora). `src/styles.css` vacío o mínimo.

- [ ] **Step 2: Escribir los tests que fallan** en `test/roulette.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { POINTER_ANGLE, easeOutCubic, pickIndex, sectorCenter, targetRotation } from '../shared/roulette';

const mod = (a: number, m: number) => ((a % m) + m) % m;

describe('pickIndex', () => {
  it('devuelve -1 con count <= 0', () => {
    expect(pickIndex(0)).toBe(-1);
    expect(pickIndex(-3)).toBe(-1);
  });
  it('devuelve un entero en [0, count)', () => {
    for (const r of [0, 0.25, 0.5, 0.75, 0.9999]) {
      const i = pickIndex(3, () => r);
      expect(Number.isInteger(i)).toBe(true);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(3);
    }
  });
  it('usa random determinista', () => {
    expect(pickIndex(3, () => 0.999)).toBe(2);
    expect(pickIndex(3, () => 0)).toBe(0);
  });
});

describe('sectorCenter', () => {
  it('centra el sector', () => {
    expect(sectorCenter(0, 4)).toBeCloseTo(Math.PI / 4);
    expect(sectorCenter(2, 4)).toBeCloseTo((2.5 * Math.PI) / 2);
  });
});

describe('targetRotation', () => {
  it('alinea el centro del sector ganador con el puntero', () => {
    for (const [idx, n] of [[0, 3], [2, 3], [4, 45], [0, 1]] as const) {
      const R = targetRotation(0, idx, n);
      expect(R).toBeGreaterThanOrEqual(4 * 2 * Math.PI);
      expect(mod(sectorCenter(idx, n) + R - POINTER_ANGLE, 2 * Math.PI)).toBeCloseTo(0, 9);
    }
  });
  it('respeta la rotación actual y extraTurns', () => {
    const current = targetRotation(0, 1, 5);
    const next = targetRotation(current, 3, 5);
    expect(next).toBeGreaterThanOrEqual(current + 4 * 2 * Math.PI);
    expect(mod(sectorCenter(3, 5) + next - POINTER_ANGLE, 2 * Math.PI)).toBeCloseTo(0, 9);
  });
});

describe('easeOutCubic', () => {
  it('extremos y monotonía', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.25)).toBeLessThan(easeOutCubic(0.5));
    expect(easeOutCubic(0.5)).toBeLessThan(easeOutCubic(0.75));
  });
});
```

- [ ] **Step 3: Ejecutar y ver fallar** — `npm test` → falla por módulo `../shared/roulette` inexistente.

- [ ] **Step 4: Implementar** `shared/types.ts` (contenido del bloque Interfaces) y `shared/roulette.ts`.

- [ ] **Step 5: Verificar** — `npm test` y `npm run typecheck` en verde.

- [ ] **Step 6: Commit** — `git add -A && git commit -m "chore: scaffold project, shared types and roulette math"` (incluye el spec ya existente).

---

### Task 2: Ediciones de killers y extracción de la fuente remota

**Files:**
- Create: `shared/killers.ts`, `shared/killers-source.ts`, `test/fixtures/characters.json`
- Test: `test/killers.test.ts`, `test/killers-source.test.ts`

**Interfaces:**
- Consumes: `KillerEdits` de `shared/types.ts`.
- Produces `shared/killers.ts`:
  ```ts
  export function norm(name: string): string; // name.trim().toLowerCase()
  export function effectiveKillers(remote: string[], edits: KillerEdits): string[];
  export function addCustomEdits(edits: KillerEdits, name: string): KillerEdits;
  export function removeKillerEdits(edits: KillerEdits, name: string): KillerEdits;
  export function resetEdits(): KillerEdits;
  ```
- Produces `shared/killers-source.ts`:
  ```ts
  export const KILLERS_SOURCE_URL = 'https://dbd.tricky.lol/api/characters';
  export const MIN_KILLERS = 20;
  export function extractKillers(raw: unknown): string[];
  export function isValidRemoteKillers(killers: string[]): boolean;
  ```

**Reglas fijadas:**
- `effectiveKillers`: recorre `remote` en orden (trim, ignora vacíos, excluye `removed` normalizado, deduplica case-insensitive), luego añade `custom` al final con las mismas reglas; devuelve nombres recortados.
- `addCustomEdits`: nombre vacío/espacios → devuelve ediciones equivalentes sin cambios; si el nombre normalizado está en `removed` lo saca; si ya está en `custom` (case-insensitive) no lo duplica; de lo contrario lo añade al final con el texto recortado. No muta la entrada.
- `removeKillerEdits`: normaliza el nombre; si está vacío no cambia; añade el normalizado a `removed` si falta y quita de `custom` cualquier coincidencia case-insensitive. No muta la entrada.
- `extractKillers`: acepta (a) objeto indexado como el real `{ "0": { id, name, role } }`, (b) array de objetos `{ name, role }`, (c) array de strings. En objetos: cada entrada debe ser objeto no nulo con `name: string` (si no, `throw new Error('Formato de respuesta inesperado')`); solo cuenta `role` string igual a `"killer"` sin distinguir mayúsculas; objeto vacío → mismo error de formato. En arrays de strings: trim, ignora vacíos y deduplica case-insensitive. Si el resultado queda vacío → `throw new Error('La fuente no contiene killers')`. Conserva el orden de la fuente, recorta y deduplica case-insensitive (usa `norm`).
- `isValidRemoteKillers`: `killers.length >= MIN_KILLERS` y todos son strings no vacíos tras trim.

Fixture `test/fixtures/characters.json` (mismo formato indexado que la API real):
```json
{
  "0": { "id": "Dwight", "name": "Dwight Fairfield", "role": "survivor" },
  "1": { "id": "Chuckles", "name": "The Trapper", "role": "killer" },
  "2": { "id": "Nurse", "name": "The Nurse", "role": "killer" },
  "3": { "id": "K27", "name": "The Onryō", "role": "killer" },
  "4": { "id": "K45", "name": "The Terrifier", "role": "killer" },
  "5": { "id": "K45b", "name": "  The Terrifier  ", "role": "killer" },
  "6": { "id": "K99", "name": "The Twins", "role": "killer" }
}
```

- [ ] **Step 1: Escribir tests que fallan** en `test/killers.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { addCustomEdits, effectiveKillers, norm, removeKillerEdits, resetEdits } from '../shared/killers';

const empty = () => ({ removed: [], custom: [] });

describe('norm', () => {
  it('recorta y pasa a minúsculas', () => {
    expect(norm('  The Onryō ')).toBe('the onryō');
  });
});

describe('effectiveKillers', () => {
  it('mantiene orden remoto, añade custom al final y deduplica', () => {
    const edits = { removed: ['  the nurse '], custom: ['My Killer', 'The Trapper', 'my killer', ''] };
    expect(effectiveKillers(['The Trapper', 'The Nurse', 'The Shape', 'the trapper'], edits))
      .toEqual(['The Trapper', 'The Shape', 'My Killer']);
  });
  it('excluye removed aunque cambien mayúsculas/espacios', () => {
    const edits = { removed: ['the onryō'], custom: ['THE ONRYŌ', 'Nuevo'] };
    expect(effectiveKillers(['The Onryō'], edits)).toEqual(['Nuevo']);
  });
});

describe('addCustomEdits', () => {
  it('ignora vacíos y devuelve ediciones equivalentes', () => {
    expect(addCustomEdits(empty(), '   ')).toEqual(empty());
  });
  it('no duplica case-insensitive y no muta la entrada', () => {
    const input = { removed: [], custom: ['The Nurse'] };
    const out = addCustomEdits(input, 'the nurse');
    expect(out).toEqual(input);
    expect(input.custom).toEqual(['The Nurse']);
  });
  it('re-agregar saca de removed y añade al final', () => {
    const out = addCustomEdits({ removed: ['the nurse', 'other'], custom: [] }, '  The Nurse ');
    expect(out).toEqual({ removed: ['other'], custom: ['The Nurse'] });
  });
});

describe('removeKillerEdits', () => {
  it('añade normalizado a removed sin duplicar y quita de custom', () => {
    const input = { removed: ['the nurse'], custom: ['The Nurse', 'The Shape'] };
    const out = removeKillerEdits(input, ' THE NURSE ');
    expect(out).toEqual({ removed: ['the nurse'], custom: ['The Shape'] });
    expect(input.custom).toEqual(['The Nurse', 'The Shape']);
  });
});

describe('resetEdits', () => {
  it('devuelve listas vacías', () => {
    expect(resetEdits()).toEqual(empty());
  });
});
```

`test/killers-source.test.ts`:

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractKillers, isValidRemoteKillers } from '../shared/killers-source';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/characters.json', import.meta.url), 'utf8'));

describe('extractKillers', () => {
  it('filtra killers del objeto indexado, recorta y deduplica', () => {
    expect(extractKillers(fixture)).toEqual(['The Trapper', 'The Nurse', 'The Onryō', 'The Terrifier', 'The Twins']);
  });
  it('acepta array de objetos y array de strings', () => {
    expect(extractKillers([{ name: 'The Hag', role: 'KILLER' }, { name: 'Meg', role: 'survivor' }])).toEqual(['The Hag']);
    expect(extractKillers([' The Wraith ', '', 'the wraith', 'The Blight'])).toEqual(['The Wraith', 'The Blight']);
  });
  it('lanza con formato inesperado', () => {
    for (const bad of [null, 42, 'x', { foo: 'bar' }, {}, [{ id: 1 }]]) {
      expect(() => extractKillers(bad)).toThrowError('Formato de respuesta inesperado');
    }
  });
  it('lanza si no hay killers', () => {
    expect(() => extractKillers([{ name: 'Dwight', role: 'survivor' }])).toThrowError('La fuente no contiene killers');
  });
});

describe('isValidRemoteKillers', () => {
  it('exige mínimo 20 y strings no vacíos', () => {
    expect(isValidRemoteKillers(Array.from({ length: 20 }, (_, i) => `K${i}`))).toBe(true);
    expect(isValidRemoteKillers(Array.from({ length: 19 }, (_, i) => `K${i}`))).toBe(false);
    expect(isValidRemoteKillers([...Array.from({ length: 19 }, (_, i) => `K${i}`), '  '])).toBe(false);
  });
});
```

- [ ] **Step 2: Ejecutar y ver fallar** — `npm test` falla por módulos inexistentes.

- [ ] **Step 3: Implementar** `shared/killers.ts`, `shared/killers-source.ts` y el fixture.

- [ ] **Step 4: Verificar** — `npm test` y `npm run typecheck` en verde.

- [ ] **Step 5: Commit** — `git add shared/killers.ts shared/killers-source.ts test/killers.test.ts test/killers-source.test.ts test/fixtures/characters.json && git commit -m "feat: killer edits merge and remote source extraction"`.

---

### Task 3: Script `fetch:killers` y semilla `data/killers.json`

**Files:**
- Create: `scripts/fetch-killers.ts`, `test/fetch-killers.test.ts`, `data/killers.json`
- Modify: `package.json` (script `fetch:killers`)

**Interfaces:**
- Consumes: `KILLERS_SOURCE_URL`, `MIN_KILLERS`, `extractKillers`, `isValidRemoteKillers` de `shared/killers-source.ts`.
- Produces `scripts/fetch-killers.ts`:
  ```ts
  export interface FetchKillersOptions {
    args: string[];
    seedPath: string;
    fetchImpl?: typeof fetch;
    now?: () => Date;
    log?: (line: string) => void;
    errorLog?: (line: string) => void;
  }
  export interface FetchKillersResult { exitCode: number; written: boolean; killers: string[] | null }
  export async function runFetchKillers(options: FetchKillersOptions): Promise<FetchKillersResult>;
  ```
  CLI (`if (import.meta.url === pathToFileURL(process.argv[1]).href)`): usa `process.argv.slice(2)`, `seedPath = fileURLToPath(new URL('../data/killers.json', import.meta.url))`, `log = console.log`, `errorLog = console.error`, y `process.exitCode = result.exitCode`.

**Comportamiento fijado:**
- Flags: `--dry-run` y `--from <archivo>`; flag desconocido o `--from` sin valor → error, `exitCode: 1`, no escribe.
- Con `--from`: lee el archivo y `JSON.parse`; `source = ruta` tal cual se pasó. Sin `--from`: `fetchImpl(KILLERS_SOURCE_URL, { signal: AbortSignal.timeout(10_000) })`, si `!res.ok` lanza error; `source = KILLERS_SOURCE_URL`.
- `killers = extractKillers(raw)`; si `!isValidRemoteKillers(killers)` lanza `Error(\`La fuente devolvió ${killers.length} killers (mínimo ${MIN_KILLERS})\`)`.
- Éxito: `log(String(killers.length))`; payload `{ updatedAt: now().toISOString(), source, killers }`; con `--dry-run` no escribe (`written: false`); si no, `mkdir(dirname(seedPath), { recursive: true })` y escribe `JSON.stringify(payload, null, 2)` (`written: true`). Devuelve `{ exitCode: 0, written, killers }`.
- Cualquier error: `errorLog(error.message)`, `exitCode: 1`, `written: false`, `killers: null`, y **no** toca `seedPath` (ni siquiera si ya existía).
- `package.json`: `"fetch:killers": "tsx scripts/fetch-killers.ts"`.

- [ ] **Step 1: Escribir tests que fallan** en `test/fetch-killers.test.ts`. Helper local `makeCharactersFile(dir, n)` que escribe `{ "0": { name: "Survivor", role: "survivor" }, "1".."n": { name: "Killer i", role: "killer" } }` en un archivo temporal (usar `mkdtemp` de `node:os`/`node:fs`).

```ts
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runFetchKillers } from '../scripts/fetch-killers';

const NOW = new Date('2026-12-17T12:00:00.000Z');

describe('runFetchKillers', () => {
  it('con --from y --dry-run no escribe y devuelve 22 killers', async () => {
    // seedPath existente con contenido "ORIGINAL"; --from archivo con 22 killers; --dry-run
    // espera { exitCode: 0, written: false, killers: [22 elementos] }, log incluye "22" y seed sigue "ORIGINAL"
  });
  it('con --from escribe payload con updatedAt, source y killers', async () => {
    // espera JSON.parse(seed) === { updatedAt: NOW.toISOString(), source: fromPath, killers: [22] }
  });
  it('si fetch falla sale con 1 y no toca la semilla', async () => {
    // fetchImpl: vi.fn().mockRejectedValue(new Error('offline')), args [] → exitCode 1, written false; seed intacta; errorLog llamado
  });
  it('si la fuente trae menos de 20 killers no escribe', async () => {
    // --from archivo con 19 killers → exitCode 1, seed intacta
  });
  it('usa KILLERS_SOURCE_URL por defecto', async () => {
    // fetchImpl devuelve Response(json 22 killers, status 200); comprueba que se llamó con KILLERS_SOURCE_URL y source escrito === KILLERS_SOURCE_URL
  });
  it('--from inexistente o JSON inválido sale con 1 sin escribir', async () => { /* ... */ });
});
```

- [ ] **Step 2: Ejecutar y ver fallar** — `npx vitest run test/fetch-killers.test.ts` falla por script inexistente.

- [ ] **Step 3: Implementar** `scripts/fetch-killers.ts` y añadir el script a `package.json`.

- [ ] **Step 4: Verificar** — `npm test` en verde; `npm run typecheck` en verde.

- [ ] **Step 5: Poblar la semilla** — ejecutar `npm run fetch:killers` contra la API real y comprobar que `data/killers.json` tiene >= 20 killers (al 2026-12-17: 45). Si la API no responde, escribir a mano `{ updatedAt: <ISO>, source: "bootstrap", killers: [...] }` con la lista conocida: The Trapper, The Wraith, The Hillbilly, The Nurse, The Hag, The Shape, The Doctor, The Huntress, The Cannibal, The Nightmare, The Pig, The Clown, The Spirit, The Legion, The Plague, The Ghost Face, The Demogorgon, The Oni, The Deathslinger, The Executioner, The Blight, The Twins, The Trickster, The Nemesis, The Cenobite, The Artist, The Onryō, The Dredge, The Mastermind, The Knight, The Skull Merchant, The Singularity, The Xenomorph, The Good Guy, The Unknown, The Lich, The Dark Lord, The Houndmaster, The Ghoul, The Animatronic, The Krasue, The First, The Slasher, The Judgment, The Terrifier (documentarlo en README como bootstrap).

- [ ] **Step 6: Commit** — `git add scripts/fetch-killers.ts test/fetch-killers.test.ts data/killers.json package.json package-lock.json && git commit -m "feat: killer list fetch script and bundled seed"`.

---

### Task 4: Store persistente y servicio de estado/giro

**Files:**
- Create: `server/store.ts`, `server/service.ts`
- Test: `test/store.test.ts`, `test/service.test.ts`

**Interfaces:**
- Consumes: tipos de `shared/types.ts`, `effectiveKillers`/`addCustomEdits`/`removeKillerEdits`/`resetEdits` de `shared/killers.ts`, `extractKillers`/`isValidRemoteKillers`/`KILLERS_SOURCE_URL` de `shared/killers-source.ts`, `pickIndex`/`targetRotation` de `shared/roulette.ts`.
- Produces `server/store.ts`:
  ```ts
  export function defaultPersistedState(): PersistedState;
  export function parsePersistedState(raw: unknown): PersistedState;
  export function loadPersistedState(filePath: string): Promise<PersistedState>;
  export function savePersistedState(filePath: string, state: PersistedState): Promise<void>;
  export function loadSeed(filePath: string): Promise<SeedData>;
  ```
- Produces `server/service.ts`:
  ```ts
  export class NoKillersError extends Error {}
  export interface KillerServiceOptions {
    stateFile: string; seedPath: string;
    fetchImpl?: typeof fetch; remoteUrl?: string;
    ttlMs?: number; upstreamTimeoutMs?: number; spinDurationMs?: number;
    now?: () => Date; random?: () => number; createId?: () => string;
  }
  export interface KillerService {
    init(): Promise<void>;
    getSnapshot(): AppSnapshot;
    addCustom(name: string): Promise<AppSnapshot>;
    remove(name: string): Promise<AppSnapshot>;
    reset(): Promise<AppSnapshot>;
    spin(): Promise<SpinEvent>;
    refreshIfStale(): Promise<void>;
    subscribe(listener: (event: AppEvent) => void): () => void;
  }
  export function createKillerService(options: KillerServiceOptions): KillerService;
  ```

**Reglas fijadas (`server/store.ts`):**
- `defaultPersistedState()` → `{ edits: { removed: [], custom: [] }, lastRemote: null, lastSpin: null }`.
- `parsePersistedState`: valida campo a campo; `edits.removed/custom` se normalizan con `norm` (ignorando no-strings y vacíos, deduplicando); `lastRemote` solo si `{ killers: array de strings no vacíos, savedAt: string }`; `lastSpin` solo si todos sus campos tienen el tipo correcto (`spinId`/`winner` string, `winnerIndex`/`durationMs`/`startedAt` number, `rotation` número finito); cualquier campo inválido cae a su default.
- `loadPersistedState`: archivo inexistente, JSON inválido o forma inválida → `defaultPersistedState()`. `savePersistedState`: `mkdir(dirname, { recursive: true })`, escribe en `${filePath}.tmp` y `rename` al destino.
- `loadSeed`: archivo inexistente/inválido → `{ killers: [], updatedAt: null }`; si no, `killers` = strings recortados, sin vacíos, deduplicados case-insensitive (sin exigir mínimo 20); `updatedAt` = string del archivo o `null`.

**Reglas fijadas (`server/service.ts`):**
- Defaults: `ttlMs = 300_000`, `upstreamTimeoutMs = 8_000`, `spinDurationMs = 4_000`, `remoteUrl = KILLERS_SOURCE_URL`, `fetchImpl = globalThis.fetch`, `now = () => new Date()`, `random = Math.random`, `createId = () => crypto.randomUUID()`.
- `init()`: carga `stateFile` y `seed`; estado en memoria `resolvedSource: KillerSource = state.lastRemote ? 'cache' : 'seed'`; `lastAttemptAt: number | null = null`; `inFlight: Promise<void> | null = null`; lanza `void refreshIfStale()` **sin esperarlo**. `init` no debe fallar por red.
- `refreshIfStale()`: si hay `inFlight` devuelve esa promesa; si `lastAttemptAt !== null && now().getTime() - lastAttemptAt < ttlMs` devuelve resuelto sin llamar a `fetchImpl`; si no, marca `lastAttemptAt`, ejecuta el intento y al terminar (éxito o fallo) pone `inFlight = null` y emite `state`. Intento: `fetchImpl(remoteUrl, { signal: AbortSignal.timeout(upstreamTimeoutMs) })`; `!res.ok` lanza; `raw = await res.json()`; `killers = extractKillers(raw)`; si `!isValidRemoteKillers(killers)` lanza; éxito → `state.lastRemote = { killers, savedAt: now().toISOString() }`, `resolvedSource = 'remote'`, `savePersistedState`. Fallo → `resolvedSource = state.lastRemote ? 'cache' : 'seed'` (sin tocar `lastRemote`). No propaga errores.
- `getSnapshot()`: lanza `void refreshIfStale()`; `base = state.lastRemote?.killers ?? seed.killers`; `killers = effectiveKillers(base, state.edits)`; `savedAt = resolvedSource === 'seed' ? seed.updatedAt : state.lastRemote?.savedAt ?? null`; devuelve `{ killers, source: resolvedSource, savedAt, lastSpin: state.lastSpin }`.
- `addCustom(name)` / `remove(name)` / `reset()`: calculan las ediciones nuevas con las funciones puras; si son iguales a las actuales devuelven `getSnapshot()` sin guardar ni emitir; si cambian, actualizan `state.edits`, guardan con `savePersistedState`, emiten `{ type: 'state', snapshot }` y devuelven el snapshot.
- `spin()`: lista efectiva como en `getSnapshot`; si está vacía lanza `NoKillersError('No hay killers en la ruleta')`; `winnerIndex = pickIndex(list.length, random)`; `rotation = targetRotation(state.lastSpin?.rotation ?? 0, winnerIndex, list.length, 4)`; crea `SpinEvent` con `spinId: createId()`, `winner: list[winnerIndex]`, `winnerIndex`, `rotation`, `durationMs: spinDurationMs`, `startedAt: now().getTime()`; guarda `state.lastSpin = spin`, persiste, emite `{ type: 'spin', spin }` y lo devuelve.
- `subscribe(listener)` añade a un `Set` y devuelve función para desuscribir.

- [ ] **Step 1: Escribir tests que fallan** en `test/store.test.ts`:
  - `parsePersistedState` con estado válido lo conserva; con `null`/`{}`/campos basura devuelve defaults; normaliza `removed`/`custom` y descarta `lastRemote` si `savedAt` no es string o `killers` no es array; descarta `lastSpin` si falta `spinId` o `rotation` no es número finito.
  - `savePersistedState` + `loadPersistedState` en archivo temporal hacen roundtrip; archivo inexistente o con `"{no json"` → defaults; tras guardar no queda `${filePath}.tmp`.
  - `loadSeed` con archivo válido `{ updatedAt, source, killers: [" The Nurse ", "", "the nurse", "The Shape"] }` → `{ killers: ["The Nurse", "The Shape"], updatedAt }`; inexistente/inválido → `{ killers: [], updatedAt: null }`.

- [ ] **Step 2: Escribir tests que fallan** en `test/service.test.ts`. Helper `mkService(overrides)` con dir temporal (`mkdtemp`), `seedPath` con 3 killers (`["The Trapper","The Nurse","The Shape"]`, `updatedAt: "2026-01-01T00:00:00.000Z"`), `stateFile`, y reloj falso `let clock = new Date("2026-12-17T12:00:00.000Z"); const now = () => clock;` + `setClock(minutes)`; `fetchImpl` configurable; helper `waitForEvent(service, "state")` que resuelve con el próximo evento de ese tipo (con `setTimeout` máximo 1000 ms para no colgar).

Tests mínimos:
  - **Init inmediato sin esperar red:** `fetchImpl` devuelve una promesa que nunca resuelve (o diferida); `await service.init()` resuelve y `getSnapshot()` devuelve `{ killers: seed, source: 'seed', savedAt: seedUpdatedAt, lastSpin: null }`; `fetchImpl` fue llamado 1 vez.
  - **Refresh en segundo plano:** con `fetchImpl` resolviendo 20+ killers (`makeCharacters(22)`), tras `init` y `await service.refreshIfStale()` (o esperando evento `state`), `getSnapshot()` → `source: 'remote'`, `savedAt: now().toISOString()`, killers remotos; `stateFile` persiste `lastRemote`; segunda llamada a `refreshIfStale` dentro del TTL no llama más a `fetchImpl`; tras avanzar el reloj 5 min, sí lo vuelve a llamar.
  - **Offline y cache:** servicio A con fetch válido guarda `lastRemote`; servicio B nuevo con mismo `stateFile` y fetch que rechaza → antes de refrescar `getSnapshot()` es `source: 'cache'` con la lista persistida; tras `refreshIfStale` sigue `source: 'cache'` y la lista intacta. Sin `lastRemote` y fetch que rechaza → `source: 'seed'`.
  - **Remoto inválido no pisa lista válida:** tras éxito, fetch devuelve 5 killers o JSON malformado → sigue `cache`/`remote` con la última lista válida (nunca killers de 5).
  - **Ediciones:** `addCustom("The Onryō")` → al final; `addCustom("  the onryō ")` no emite ni cambia; `remove("The Nurse")` la excluye; `addCustom("The Nurse")` la restaura y sale de `removed`; `reset()` vuelve a la lista base; ediciones persisten en una instancia nueva con el mismo `stateFile`; `addCustom("  ")` no emite; el input de `addCustomEdits` no se muta.
  - **Giro:** con 3 killers y `random: () => 0` → `winner = "The Trapper"`, `winnerIndex = 0`, `durationMs = 4000`, `startedAt = clock.getTime()`, `rotation = targetRotation(0, 0, 3)`, evento `spin` recibido idéntico; segundo giro con `random: () => 0.999` → `winner = "The Shape"`, `rotation = targetRotation(prev.rotation, 2, 3)`; `lastSpin` persiste tras nueva instancia; lista vacía (seed vacía) → `spin()` rechaza con `NoKillersError`; un solo killer → `winner` es ese y rotación alineada a `sectorCenter(0, 1)`.
  - **Suscripción:** `subscribe` recibe eventos y deja de recibirlos tras desuscribir.

- [ ] **Step 3: Ejecutar y ver fallar** — `npx vitest run test/store.test.ts test/service.test.ts` falla por módulos inexistentes.

- [ ] **Step 4: Implementar** `server/store.ts` y `server/service.ts`.

- [ ] **Step 5: Verificar** — `npm test` y `npm run typecheck` en verde.

- [ ] **Step 6: Commit** — `git add server/store.ts server/service.ts test/store.test.ts test/service.test.ts && git commit -m "feat: persistent server state and killer service"`.

---

### Task 5: Servidor HTTP (`/api/*`, SSE, estáticos seguros y fallback de puertos)

**Files:**
- Create: `server/port.ts`, `server/static.ts`, `server/api.ts`, `server/app-server.ts`
- Test: `test/port.test.ts`, `test/server.test.ts`

**Interfaces:**
- Consumes: `KillerService`, `createKillerService`, `NoKillersError` de `server/service.ts`; `AppSnapshot`, `AppEvent`, `SpinEvent` de `shared/types.ts`.
- Produces:
  ```ts
  // server/port.ts
  export function listenWithFallback(
    server: import('node:http').Server,
    options: { host: string; startPort: number; endPort: number },
  ): Promise<number>;

  // server/static.ts
  export function createStaticHandler(distDir: string): (req: IncomingMessage, res: ServerResponse) => Promise<void>;

  // server/api.ts
  export function createApiHandler(service: KillerService): (req: IncomingMessage, res: ServerResponse) => Promise<void>;

  // server/app-server.ts
  export interface AppServerOptions {
    distDir: string; seedPath: string; stateFile: string;
    fetchImpl?: typeof fetch; remoteUrl?: string;
    ttlMs?: number; upstreamTimeoutMs?: number; spinDurationMs?: number;
    now?: () => Date; random?: () => number; createId?: () => string;
  }
  export interface AppServer {
    server: import('node:http').Server;
    service: KillerService;
    close(): Promise<void>;
  }
  export function createAppServer(options: AppServerOptions): Promise<AppServer>;
  ```

**Reglas fijadas:**
- `listenWithFallback`: intenta `server.listen(port, host)` desde `startPort` hasta `endPort`; en `EADDRINUSE` prueba el siguiente; otro error o rango agotado → rechaza (`Error('No hay puertos disponibles')`). Devuelve el puerto real (`(server.address() as AddressInfo).port`).
- `createAppServer`: crea el servicio con `fetchImpl/remoteUrl/ttlMs/upstreamTimeoutMs/spinDurationMs/now/random/createId` recibidos, `await service.init()`, crea `http.Server` cuyo handler parsea la URL (`new URL(req.url ?? '/', 'http://localhost')`; error → 400), despacha a `apiHandler` si el pathname empieza con `/api/`, si no a `staticHandler`; errores no capturados → 500 JSON (o destruye si ya se enviaron cabeceras). `close()`: `server.close(cb)` + `server.closeAllConnections()` y resuelve (si no estaba escuchando, resuelve igual). `createAppServer` no llama a `listen`.
- **Seguridad `/api/*`:** leer `Host`; extraer hostname (quitar `:puerto`; soportar `[::1]:puerto`); debe ser `127.0.0.1`, `localhost` o `::1`; si no → 403 `{ error: 'Origen no permitido' }`. En POST: si existe cabecera `Origin`, su hostname (`new URL(origin)`, inválida → 403) debe ser loopback de esa lista; sin `Origin` se permite. Todas las respuestas JSON llevan `Content-Type: application/json; charset=utf-8` y `Cache-Control: no-store`.
- **Rutas:**
  - `GET /api/state` y `GET /api/killers` → 200 `service.getSnapshot()`.
  - `POST /api/killers/custom` y `POST /api/killers/remove`: cuerpo JSON `{ name: string }` (límite 10 240 bytes; JSON inválido, cuerpo no-objeto o `name` no string → 400 `{ error: 'Cuerpo inválido' }`; nombre cadena vacía/espacios se pasa al servicio y responde 200 sin cambios) → 200 snapshot resultante.
  - `POST /api/killers/reset` → 200 snapshot.
  - `POST /api/spin` → 200 `SpinEvent`; si `NoKillersError` → 409 `{ error: 'No hay killers en la ruleta' }`.
  - `GET /api/events` → SSE: cabeceras `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-store`, `Connection: keep-alive`; al conectar escribe `event: state\ndata: <JSON snapshot>\n\n`; por cada `AppEvent` escribe `event: state` con `event.snapshot` o `event: spin` con `event.spin`; heartbeat `: ping\n\n` cada 15 000 ms; en `req.on('close')` desuscribe y limpia el intervalo.
  - Método no permitido (API) → 405 `{ error: 'Método no permitido' }`; ruta `/api/*` desconocida → 404 `{ error: 'No encontrado' }`. HEAD no se soporta en API (405).
- **Estáticos (`createStaticHandler`):** solo GET/HEAD (si no → 405); decodificar pathname (malformado → 400); rechazar segmentos `..` o ruta resuelta fuera de `distDir` → 404; `/` → `index.html`; sin fallback SPA (archivo inexistente → 404); tipos: `.html` `text/html; charset=utf-8`, `.js` `text/javascript; charset=utf-8`, `.css` `text/css; charset=utf-8`, `.json` `application/json; charset=utf-8`, `.svg` `image/svg+xml`, `.png` `image/png`, `.ico` `image/x-icon`, `.woff2` `font/woff2`, resto `application/octet-stream`; HEAD sin cuerpo.

- [ ] **Step 1: Escribir tests que fallan** en `test/port.test.ts`: ocupar dos puertos consecutivos con `http.createServer().listen(port, '127.0.0.1')` (usar puertos efímeros: obtener uno libre con `listen(0)`, luego reservar `p` y `p+1` puede ser frágil; en su lugar crear dos servidores en `p` y siguiente libre concreto, o aceptar el primer puerto que devuelva `listenWithFallback` y comprobar que no es ninguno ocupado y que está dentro del rango). Test fijo: ocupar un puerto `p` (tomado de un server efímero, luego cerrar y reabrir en `p`... mejor: crear server A en puerto 0 → puerto `p`; llamar `listenWithFallback` con `startPort: p, endPort: p + 10` sobre un server B nuevo → devuelve un entero `> p` y `<= p + 10`, distinto de `p`; cerrar ambos). Segundo test: rango agotado con un solo puerto ocupado (`startPort = endPort = p`) → rechaza.

- [ ] **Step 2: Escribir tests que fallan** en `test/server.test.ts`. Helper `startServer(overrides)`:
  - Crea `mkdtemp` con `dist/index.html` (`<!doctype html><title>Ruleta</title>`), `dist/assets/app.js` (`console.log('ok')`), `seed.json` con 3 killers (`updatedAt: "2026-01-01T00:00:00.000Z"`), y devuelve `appServer`, `baseUrl = http://127.0.0.1:${port}`, `tmpDir`, `stateFile`; `server.listen(0, '127.0.0.1')`. Añade helper `makeCharacters(n, prefix = 'Killer')` que devuelve `{ "0": { name: "Survivor", role: "survivor" }, "1"..: { name: \`${prefix} ${i}\`, role: "killer" } }` con `n` killers; `deferred<T>()`; `waitForEvent`, `readSse(url, count)` que hace `fetch(url, { signal })`, lee el stream con `getReader()` y `TextDecoder`, parsea bloques `event:`/`data:` separados por `\n\n`, y aborta al reunir `count` eventos o a los 2000 ms.

  Tests (todos hacen cleanup en `afterEach` con `appServer.close()` y `rm(tmpDir, { recursive: true, force: true })`):
  1. **Respuesta inmediata con fetch pendiente:** `fetchImpl` devuelve promesa diferida; `GET /api/killers` → 200 con `source: 'seed'` y los 3 killers de la semilla **antes** de resolver el fetch (la petición no espera a la red). Luego resolver el fetch con 22 killers y esperar el evento `state` del SSE (`source: 'remote'`, 22 killers); un segundo `GET /api/killers` devuelve la lista remota.
  2. **Alias y forma:** `GET /api/state` y `GET /api/killers` devuelven el mismo `AppSnapshot` (`killers`, `source`, `savedAt`, `lastSpin`).
  3. **TTL:** con reloj falso, dos `GET /api/killers` seguidos dentro de 5 min → `fetchImpl` llamado 1 vez; avanzar 5 min + 1 ms y pedir otra vez → 2 llamadas.
  4. **Remoto inválido:** `fetchImpl` devuelve 5 killers válidos en forma pero < 20 (o JSON `{foo:"bar"}`) → nunca se pasa a `source: 'remote'`; sigue `seed`/`cache` con la lista previa.
  5. **Ediciones por HTTP:** `POST /api/killers/custom {name:"Nuevo Killer"}` → aparece al final; `POST /api/killers/remove {name:"The Nurse"}` → desaparece; re-agregar `"The Nurse"` como custom → reaparece al final; `POST /api/killers/reset` → lista base; `POST /api/killers/custom {name:"   "}` → 200 sin cambios; `name` ausente o cuerpo `"no json"` → 400; persistencia: cerrar el servidor, crear otro con el **mismo `stateFile`** (distinto puerto efímero) → conserva las ediciones (cubre cambio de puerto/reinicio).
  6. **Giro y sincronización:** con `random: () => 0` y 3 killers de semilla, `POST /api/spin` → 200 `SpinEvent` (mismo shape que `shared/types.ts`), ganador `"The Trapper"`, `rotation === targetRotation(0, 0, 3)`, `durationMs === 4000`; un cliente SSE conectado antes recibe `spin` con el mismo `spinId`; segundo giro con `random: () => 0.999` parte de la rotación anterior; estado sin killers (seed vacía `killers: []`) → 409 `{error:'No hay killers en la ruleta'}`; un solo killer → 200 con ese ganador.
  7. **SSE inicial:** `GET /api/events` devuelve `text/event-stream` y el primer evento es `state` con el snapshot actual.
  8. **Estáticos:** `GET /` → 200 `text/html`; `GET /assets/app.js` → 200 `text/javascript`; `POST /` → 405; petición cruda con `http.request` a `GET /../secret.txt` (crear `tmpDir/secret.txt` fuera de `dist`) y `/%2e%2e/secret.txt` → 400 o 404 y el cuerpo no contiene el secreto; archivo inexistente → 404; `HEAD /` → 200 sin cuerpo.
  9. **Seguridad API:** petición cruda con `Host: evil.example` a `/api/state` → 403; `POST /api/spin` con `Origin: http://evil.example` → 403; `POST /api/killers/reset` sin `Origin` → 200; `GET /api/nope` → 404; `PATCH /api/state` → 405; todas las respuestas `/api/*` llevan `Cache-Control: no-store`.
  10. **Estado corrupto:** `stateFile` con `"{roto"` → el servidor arranca y sirve la semilla (`source: 'seed'`).

- [ ] **Step 3: Ejecutar y ver fallar** — `npx vitest run test/port.test.ts test/server.test.ts` falla por módulos inexistentes.

- [ ] **Step 4: Implementar** `server/port.ts`, `server/static.ts`, `server/api.ts`, `server/app-server.ts`.

- [ ] **Step 5: Verificar** — `npm test` y `npm run typecheck` en verde.

- [ ] **Step 6: Commit** — `git add server test/port.test.ts test/server.test.ts && git commit -m "feat: local HTTP server with API, SSE, safe static and port fallback"`.

---

### Task 6: Renderer base — cliente API, rueda canvas, giro sincronizado, overlay y plugin Vite

**Files:**
- Create: `src/api.ts`, `src/components/Wheel.tsx`, `src/App.tsx` (reemplaza el mínimo), `src/styles.css`, `test/App.test.tsx`
- Modify: `vite.config.ts` (plugin dev API), `src/main.tsx` si hace falta

**Interfaces:**
- Consumes: `AppSnapshot`, `AppEvent`, `SpinEvent` de `shared/types.ts`; `createKillerService` de `server/service.ts`; `createApiHandler` de `server/api.ts`; `easeOutCubic` de `shared/roulette.ts`; `POINTER_ANGLE` no hace falta en la UI (la rotación ya viene calculada).
- Produces `src/api.ts`:
  ```ts
  export async function fetchSnapshot(): Promise<AppSnapshot>;          // GET /api/state
  export async function addCustom(name: string): Promise<AppSnapshot>;  // POST /api/killers/custom
  export async function removeKiller(name: string): Promise<AppSnapshot>;// POST /api/killers/remove
  export async function resetKillers(): Promise<AppSnapshot>;           // POST /api/killers/reset
  export async function requestSpin(): Promise<SpinEvent>;              // POST /api/spin; !ok → throw Error(body.error)
  export function subscribeEvents(onEvent: (event: AppEvent) => void): () => void; // EventSource('/api/events')
  ```
  `subscribeEvents` escucha los eventos `state` y `spin` y reconstruye `AppEvent` con `JSON.parse(e.data)`.
- Produces `src/components/Wheel.tsx`:
  ```ts
  export interface WheelHandle {
    spinTo(targetRotation: number, durationMs: number, onDone: () => void): void;
    setRotation(rotation: number): void;
  }
  interface WheelProps { killers: string[]; onClick?: () => void }
  export const Wheel: React.ForwardRefExoticComponent<WheelProps & React.RefAttributes<WheelHandle>>;
  ```
  Internamente: canvas 2D con `devicePixelRatio`, se redibuja al cambiar `killers` o tamaño (listener `resize`), sectores en sentido horario desde +X con ángulo `rotation + i * (2π/n)` (canvas y-down: ángulo positivo = horario), paleta fija de 6 colores `['#c0392b','#e67e22','#f1c40f','#27ae60','#2980b9','#8e44ad']`, etiquetas con `fontPx = Math.max(10, Math.min(28, 500 / n))`, texto blanco con contorno oscuro, puntero triangular arriba, fondo del canvas transparente (sin `fillRect` de fondo); lista vacía → círculo gris con texto "Sin killers". `spinTo` cancela cualquier `requestAnimationFrame` previo, anima desde la rotación actual a `targetRotation` con `easeOutCubic` durante `durationMs` y llama `onDone()` al terminar (si se cancela por un nuevo `spinTo`/`setRotation`/desmontaje, no llama `onDone`). `setRotation(r)` cancela animación y dibuja en `r`. `onClick` se pasa al `<canvas>`.
- `App.tsx` (sin panel todavía; el panel llega en Task 7):
  - `overlay = new URLSearchParams(window.location.search).get('overlay') === '1'`; si es true, añade clase `overlay` a `document.documentElement` y `document.body` (y la quita al desmontar).
  - Estado: `snapshot` (`AppSnapshot | null`), `wheelKillers` (`string[]`), `spinning` (bool), `result` (`string | null`), `error` (`string | null`), `loading` hasta el primer snapshot.
  - Al montar: `fetchSnapshot()` y `subscribeEvents(...)` en paralelo; el primer snapshot que llegue (fetch o evento `state` inicial) inicializa `wheelKillers = snap.killers`, `setRotation(snap.lastSpin?.rotation ?? 0)`, `result = snap.lastSpin?.winner ?? null`. Eventos `state` posteriores: actualizan `snapshot`; si `!spinning` actualizan `wheelKillers`; si `spinning`, guardan la lista pendiente y la aplican al terminar el giro.
  - Evento `spin`: `spinning = true`, `result = null`; `elapsed = Date.now() - spin.startedAt`; `remaining = spin.durationMs - elapsed`; si `remaining <= 0` → `setRotation(spin.rotation)`, `result = spin.winner`, `spinning = false`; si no → `spinTo(spin.rotation, remaining, () => { result = spin.winner; spinning = false; wheelKillers = último snapshot.killers; })`.
  - Girar: `handleSpin` hace `requestSpin()` (ignora la respuesta; la animación llega por SSE); si falla, `error = mensaje`. Se dispara con click en `#spin-btn`, con `Space` (si el foco no está en `input`/`textarea`/`select`/`contentEditable`, `preventDefault`, sin repetir con `e.repeat`) y, en overlay, con click en el canvas (`Wheel onClick`).
  - Render: si no hay snapshot → `<div>Cargando…</div>` (o error si falló la carga inicial). Con snapshot: `<Wheel ref={wheelRef} killers={wheelKillers} onClick={overlay ? handleSpin : undefined} />`, `<div id="result">{result ?? (snapshot.killers.length === 0 ? 'Agrega al menos 2 killers' : '')}</div>`, y si `!overlay`: `<button id="spin-btn" type="button" disabled={spinning || snapshot.killers.length === 0} onClick={handleSpin}>GIRAR</button>` y `<span id="pool-count">{snapshot.killers.length} killers</span>`. El contenedor raíz puede ser `<div className="app">`.
  - `error` visible como `role="alert"` (por ahora dentro de App; en Task 7 se pasa al panel).
- `vite.config.ts`: añadir `devApiPlugin()`: `apply: 'serve'`; `configureServer(server)` crea el servicio con `stateFile: path.resolve(root, '.dev-state/state.json')`, `seedPath: path.resolve(root, 'data/killers.json')`, `await service.init()`, y monta middleware: si `req.url?.startsWith('/api/')` llama a `createApiHandler(service)(req, res)` y no llama a `next()`; si no, `next()`. `root = fileURLToPath(new URL('.', import.meta.url))`.
- `src/styles.css`: layout oscuro (`background:#111; color:#f5f5f5; font-family: system-ui, sans-serif`), rueda centrada (`canvas { width: min(70vmin, 560px); aspect-ratio: 1; }` o similar), botón grande, `#result` con `font-size: clamp(2rem, 6vw, 4.5rem); font-weight: 700; text-align: center; min-height: 1.2em`, y para overlay: `html.overlay, html.overlay body, html.overlay #root { background: transparent !important; }`, ocultar todo lo que no sea rueda/resultado en overlay (el JSX ya no los renderiza).

- [ ] **Step 1: Escribir tests que fallan** en `test/App.test.tsx` con `// @vitest-environment jsdom` en la primera línea. Mocks:
  - `vi.mock('../src/components/Wheel', ...)`: componente falso con `forwardRef` que expone `setRotation` y `spinTo` a través de espías exportados del mock (`wheelSpies`), renderiza `<div data-testid="wheel">{killers.join('|')}</div>` y un `<button data-testid="wheel-click">` si recibe `onClick`.
  - `FakeEventSource` (`vi.stubGlobal('EventSource', FakeEventSource)`) con `instances`, `addEventListener(type, cb)`, `close()`, y `emit(type, payload)` que llama a los listeners con `{ data: JSON.stringify(payload) }`.
  - `fetch` mockeado con `vi.stubGlobal('fetch', vi.fn(...))` respondiendo según URL: `/api/state` → snapshot; `/api/spin` → `SpinEvent`; mutaciones → snapshot.
  - Snapshot base: `{ killers: ['The Trapper','The Nurse','The Shape'], source: 'seed', savedAt: null, lastSpin: null }`.

  Tests:
  1. **Carga inicial:** render → aparece `GIRAR`, `3 killers`, la rueda muestra `The Trapper|The Nurse|The Shape`, `#result` vacío, `setRotation(0)` llamado.
  2. **Giro completo por botón:** click en `GIRAR` → `fetch` con URL `/api/spin` y `method: 'POST'`; emitir evento SSE `spin` `{ spinId:'s1', winner:'The Nurse', winnerIndex:1, rotation:10, durationMs:4000, startedAt: Date.now() }` → botón deshabilitado y `spinTo(10, ~4000, cb)` llamado; invocar `cb()` dentro de `act` → `#result` muestra `The Nurse`, botón habilitado. (Usar `vi.useFakeTimers()` o aceptar `remaining <= 4000` en la aserción.)
  3. **Giro con barra espaciadora:** `fireEvent.keyDown(window, { code: 'Space' })` → POST `/api/spin`; con foco en un `<input>` no lo llama.
  4. **0 killers / 1 killer:** con snapshot de 0 killers el botón está deshabilitado y se muestra `Agrega al menos 2 killers`; con 1 killer el botón está habilitado y no aparece el mensaje.
  5. **Overlay abierto tarde:** snapshot inicial con `lastSpin = { ..., winner:'The Shape', rotation: 7 }` → `setRotation(7)` y `#result` muestra `The Shape` sin `spinTo`; además en `/?overlay=1` (fijar URL con `window.history.replaceState({}, '', '/?overlay=1')` antes de renderizar) no existen `GIRAR`, `#pool-count` ni panel, `document.documentElement` y `document.body` tienen clase `overlay`, y click en la rueda hace POST `/api/spin`.
  6. **Overlay a mitad de giro / giro expirado:** evento `spin` con `startedAt: Date.now() - 5000` y `durationMs: 4000` → `setRotation(rotation)` directo, `#result` con el ganador, sin `spinTo`; evento con `startedAt: Date.now() - 1000` → `spinTo` con duración restante (`<= 3000` y `> 0`).
  7. **Lista actualizada durante giro:** iniciar giro; emitir `state` con `killers: ['A','B']` → la rueda sigue mostrando la lista anterior mientras gira; al completar `onDone` → la rueda muestra `A|B`.
  8. **Error de giro:** `POST /api/spin` responde 409 `{error:'No hay killers en la ruleta'}` → se muestra el mensaje en un `role="alert"`.

- [ ] **Step 2: Ejecutar y ver fallar** — `npx vitest run test/App.test.tsx` falla por módulos inexistentes.

- [ ] **Step 3: Implementar** `src/api.ts`, `src/components/Wheel.tsx`, `src/App.tsx`, `src/styles.css`, y el plugin en `vite.config.ts`.

- [ ] **Step 4: Verificar** — `npm test` y `npm run typecheck` en verde.

- [ ] **Step 5: Verificación manual dev** — `npm run dev`; abrir `http://127.0.0.1:5173/`: la rueda se dibuja, `GIRAR`/espacio giran ~4 s y muestran el ganador; abrir `http://127.0.0.1:5173/?overlay=1` en otra pestaña: solo rueda y resultado, girar desde la primera pestaña anima la segunda (SSE); `curl http://127.0.0.1:5173/api/state` devuelve JSON con `source`.

- [ ] **Step 6: Commit** — `git add src vite.config.ts test/App.test.tsx && git commit -m "feat: React app, canvas wheel, synchronized spins and overlay shell"`.

---

### Task 7: Panel de gestión, estado, formato de fecha, URL de OBS y modo overlay completo

**Files:**
- Create: `src/components/ManagePanel.tsx`, `src/format.ts`, `test/ManagePanel.test.tsx`
- Modify: `src/App.tsx`, `src/styles.css`, `test/App.test.tsx`

**Interfaces:**
- Consumes: `AppSnapshot` de `shared/types.ts`; `addCustom`, `removeKiller`, `resetKillers` de `src/api.ts`.
- Produces `src/format.ts`:
  ```ts
  export function formatSavedAt(savedAt: string | null, now?: Date): string;
  ```
  Reglas: `null`/fecha inválida → `'sin fecha'`; diferencia < 60 s → `'hace instantes'`; < 60 min → `` `hace ${Math.floor(diff/60000)} min` ``; < 24 h → `` `hace ${Math.floor(diff/3600000)} h` ``; si no → `` `hace ${Math.floor(diff/86400000)} días` ``.
- Produces `src/components/ManagePanel.tsx`:
  ```ts
  export interface ManagePanelProps {
    snapshot: AppSnapshot;
    error: string | null;
    onAdd: (name: string) => void;
    onRemove: (name: string) => void;
    onReset: () => void;
  }
  export function ManagePanel(props: ManagePanelProps): JSX.Element;
  ```
  Contenido y textos exactos:
  - `<section id="panel">` con título `Gestionar killers`.
  - Formulario `<form id="add-form">` con `<input id="add-input" placeholder="Nombre del killer" />` y botón `Agregar`; al enviar: `trim()`, si queda vacío no llama a `onAdd`, si no llama `onAdd(trimmed)` y limpia el input.
  - Lista `<ul id="killer-list">`: por cada killer, `<li>` con `<span>{name}</span>` y `<button type="button" aria-label={\`Quitar ${name}\`}>Quitar</button>` que llama `onRemove(name)`.
  - `<button type="button" id="reset-btn">Restaurar lista</button>` → `onReset()`.
  - `<div id="status">` con el texto exacto según `snapshot.source` (usando `formatSavedAt(snapshot.savedAt, new Date())`):
    - `remote`: `` `${n} killers · actualizado ${formatSavedAt(...)}` ``
    - `cache`: `` `${n} killers · usando última lista guardada (${formatSavedAt(...)})` ``
    - `seed`: `` `${n} killers · lista incluida` ``
  - `<div id="overlay-box">`: etiqueta `URL para OBS (fuente Navegador):`, `<code id="overlay-url">{`${window.location.origin}/?overlay=1`}</code>` y `<button type="button" id="copy-overlay-btn">Copiar URL del overlay</button>`; al pulsar, `await navigator.clipboard.writeText(url)` y el botón pasa a `¡Copiado!`; si falla, el botón pasa a `No se pudo copiar`.
  - Si `error` no es null: `<div id="panel-error" role="alert">{error}</div>`.
- `App.tsx`: añade handlers `handleAdd`, `handleRemove`, `handleReset` que llaman a la API, actualizan `snapshot` y `error` (`setSnapshot(result)`; en error `setError(message)`); renderiza `<ManagePanel snapshot={snapshot} error={error} onAdd={handleAdd} onRemove={handleRemove} onReset={handleReset} />` solo cuando `snapshot` existe y `!overlay`. El `error` de giro también se pasa al panel (en overlay, mostrar el error como `role="alert"` solo si existe, sin panel).

- [ ] **Step 1: Escribir tests que fallan** en `test/ManagePanel.test.tsx` (`// @vitest-environment jsdom`):
  - Renderiza 3 killers; el input y botón `Agregar` existen; enviar `The Nurse` llama `onAdd('The Nurse')` y limpia el input; enviar `"   "` no llama `onAdd`.
  - Click en `button` `Quitar The Shape` llama `onRemove('The Shape')`; click en `Restaurar lista` llama `onReset()`.
  - Estado exacto por origen (fijar `vi.setSystemTime(new Date('2026-12-17T12:10:00.000Z'))` con `vi.useFakeTimers()`):
    - `remote` con `savedAt: '2026-12-17T12:05:00.000Z'` → `3 killers · actualizado hace 5 min`
    - `cache` con el mismo `savedAt` → `3 killers · usando última lista guardada (hace 5 min)`
    - `seed` → `3 killers · lista incluida`
  - URL de overlay: `#overlay-url` muestra `${window.location.origin}/?overlay=1`; mock de `navigator.clipboard.writeText` (resuelto) → click en `Copiar URL del overlay` lo llama con esa URL y el botón muestra `¡Copiado!`.
  - `error` no nulo se muestra en `#panel-error`.
  - `formatSavedAt`: probar `'sin fecha'`, `'hace instantes'` (30 s), `'hace 5 min'`, `'hace 3 h'`, `'hace 2 días'` (usar `now` explícito).

- [ ] **Step 2: Añadir test de integración en `test/App.test.tsx`:**
  - Agregar killer desde el panel: escribir en `#add-input`, enviar formulario → `fetch` POST `/api/killers/custom` con `{ name: 'Nuevo' }` y la lista de la rueda/panel se actualiza con el snapshot devuelto.
  - Quitar y restaurar llaman a los endpoints correctos.
  - En overlay (`/?overlay=1`) no existe `#panel`, `GIRAR` ni `#pool-count`, sí `#result` y la rueda.
  - Error de un POST (p. ej. 500 `{error:'Fallo'}`) se muestra en `#panel-error`.

- [ ] **Step 3: Ejecutar y ver fallar** — `npx vitest run test/ManagePanel.test.tsx test/App.test.tsx`.

- [ ] **Step 4: Implementar** `src/format.ts`, `src/components/ManagePanel.tsx`, cambios en `src/App.tsx` y `src/styles.css`.

- [ ] **Step 5: Verificar** — `npm test` y `npm run typecheck` en verde; manual con `npm run dev`: agregar/quitar/restaurar persiste al recargar (archivo `.dev-state/state.json`), la URL del overlay se copia, `?overlay=1` mantiene transparencia.

- [ ] **Step 6: Commit** — `git add src test/ManagePanel.test.tsx test/App.test.tsx && git commit -m "feat: killer management panel, status, OBS URL and overlay mode"`.

---

### Task 8: Electron, empaquetado NSIS, README y verificación final

**Files:**
- Create: `electron/main.ts`, `scripts/build-node.mjs`, `README.md`
- Modify: `package.json` (main, build config, scripts)

**Interfaces:**
- Consumes: `createAppServer` de `server/app-server.ts`, `listenWithFallback` de `server/port.ts`.
- `package.json`: añadir `"main": "dist-electron/main.mjs"`; scripts:
  - `"build:node": "node scripts/build-node.mjs"`
  - `"build": "vite build && npm run build:node"`
  - `"start": "npm run build && electron ."`
  - `"dev:electron": "concurrently -k \"vite\" \"wait-on tcp:127.0.0.1:5173 && npm run build:node && cross-env VITE_DEV_SERVER_URL=http://127.0.0.1:5173 electron .\""`
  - `"dist": "npm run build && electron-builder --win nsis"`
  - `"build"` (config electron-builder en `package.json`):
    ```json
    {
      "appId": "com.ruletadbd.app",
      "productName": "Ruleta DBD",
      "files": ["dist/**", "dist-electron/**", "data/**", "package.json"],
      "win": { "target": [{ "target": "nsis", "arch": ["x64"] }] },
      "directories": { "output": "release" }
    }
    ```
    (usar el `appId` que prefiera el implementador, p. ej. `com.ruleta-dbd.app`; sin firma de código).
- `scripts/build-node.mjs`: `esbuild.build({ entryPoints: ['electron/main.ts' resuelto con fileURLToPath], outfile: 'dist-electron/main.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['electron'], sourcemap: true })`.
- `electron/main.ts`:
  - `app.requestSingleInstanceLock()`; si no se obtiene, `app.quit()`; en `second-instance` restaurar/enfocar la ventana existente.
  - `app.whenReady()`: si `process.env.VITE_DEV_SERVER_URL` existe → `url = devUrl` y no se levanta servidor propio (Vite ya monta `/api`). Si no:
    - `root = app.getAppPath()`; `appServer = await createAppServer({ distDir: path.join(root, 'dist'), seedPath: path.join(root, 'data', 'killers.json'), stateFile: path.join(app.getPath('userData'), 'state.json') })`.
    - `port = await listenWithFallback(appServer.server, { host: '127.0.0.1', startPort: Number(process.env.PORT) || 5173, endPort: 5183 })`; si falla → `dialog.showErrorBox('Ruleta DBD', 'No se pudo iniciar el servidor local (puertos 5173–5183 ocupados).')` + `app.quit()`.
    - `url = \`http://127.0.0.1:${port}/\``.
  - `new BrowserWindow({ width: 1200, height: 820, autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false } })`, `loadURL(url)`; en `window-all-closed` → `app.quit()`; cerrar `appServer` en `before-quit`.
- `README.md` en español: requisitos (Windows, Node >= 22), scripts (`npm install`, `npm run dev`, `npm run dev:electron`, `npm start`, `npm test`, `npm run typecheck`, `npm run fetch:killers`, `npm run dist`), uso en OBS (Abrir app → copiar URL del overlay → OBS fuente "Navegador" → `http://127.0.0.1:5173/?overlay=1`, fondo transparente, "Actualizar cuando esté activa"; si el puerto cambió, usar la URL que muestra la app), cómo funciona la lista automática y las ediciones (remoto → última lista guardada → semilla; quitar/añadir/restaurar), nota de bootstrap si la semilla se escribió a mano, aviso de SmartScreen (sin firma de código) y que el overlay requiere la app abierta.

- [ ] **Step 1: Crear `scripts/build-node.mjs` y `electron/main.ts`; actualizar `package.json` (main, scripts, config de electron-builder).**
- [ ] **Step 2: Verificación automática** — `npm run typecheck` y `npm test` en verde.
- [ ] **Step 3: Verificación build/escritorio** — `npm run build`; `npm start`: se abre la ventana Electron en `http://127.0.0.1:5173/` (o siguiente puerto libre), la rueda gira, agregar/quitar persiste tras cerrar y reabrir (archivo `state.json` en `userData`), copiar URL del overlay funciona; `npm run dev:electron` carga la UI desde Vite. Matar el proceso y comprobar que no quedan instancias duplicadas (el segundo `npm start` enfoca la ventana existente).
- [ ] **Step 4: Instalador** — `npm run dist`; comprobar que se genera el instalador NSIS en `release/` (p. ej. `release/Ruleta DBD Setup 1.0.0.exe`); instalar/ejecutar si es posible y repetir el smoke de la ventana y del overlay. Si `electron-builder` falla por falta de icono, usar el icono por defecto de Electron (no bloquear por estética).
- [ ] **Step 5: Verificación OBS/overlay** — con la app abierta, abrir `http://127.0.0.1:<puerto>/?overlay=1`: solo rueda y resultado, fondo transparente (comprobar en OBS como fuente Navegador o inspeccionando que `html`/`body` tienen `background: transparent`); girar desde la ventana de la app mueve el overlay; recargar el overlay y comprobar que muestra el último ganador.
- [ ] **Step 6: Commit** — `git add electron scripts/build-node.mjs package.json package-lock.json README.md && git commit -m "feat: Electron desktop shell, NSIS packaging and docs"`.

---

## Self-review notes

- **Cobertura del spec:** objetivos (ruleta, lista automática, editable, persistente, Electron, overlay OBS, offline) mapeados a Tasks 2–8; seguridad loopback y precedencia remoto→cache→seed en Tasks 4–5; tipado estricto en Tasks 1–8; Review Focus con tests en Tasks 2, 4, 5, 6 y 7.
- **Consistencia de tipos:** `AppSnapshot`/`AppEvent`/`SpinEvent`/`PersistedState` definidos una vez en Task 1 y consumidos con los mismos nombres en Tasks 2–7. `KillerService` (Task 4) es lo único que consumen `server/api.ts` y `vite.config.ts` (Tasks 5–6). `WheelHandle` (Task 6) es lo único que usa `App.tsx`. `ManagePanelProps` (Task 7) coincide con las props que pasa `App.tsx`.
- **Decisión de implementación:** el refresco remoto es en segundo plano (no bloquea `GET /api/state`), coherente con la aclaración añadida al spec.
