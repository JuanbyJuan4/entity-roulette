# Diseños de sorteo seleccionables: Lootbox, Cartas y Tragamonedas

Fecha: 2026-12-18
Estado: pendiente de aprobación
Complementa a `docs/superpowers/specs/2026-12-18-lootbox-reel-design.md` y
`docs/superpowers/specs/2026-12-17-ruleta-dbd-design.md`. En conflicto, manda
este documento para la selección de diseño y los estilos nuevos.

## Intención y por qué

Al streamer le gusta el reel actual tipo lootbox y quiere poder cambiar el
aspecto del sorteo para variar el stream. Aprobó dos estilos nuevos a partir
de mockups en el navegador —**Cartas** y **Tragamonedas**— y descartó el de
**Caja**. El sorteo, la lista de killers, los ajustes, los sonidos, el overlay
y las actualizaciones siguen funcionando igual; solo cambia la representación
visual del giro.

## Objetivos

- Añadir un ajuste **Diseño** en **Ajustes** con tres opciones:
  - **Lootbox** (el reel actual, opción por defecto),
  - **Cartas**,
  - **Tragamonedas**.
- El diseño elegido se guarda con el resto de ajustes, se sincroniza con el
  overlay (la ventana y OBS muestran el mismo estilo) y sobrevive a reinicios
  y actualizaciones.
- Cada estilo mantiene el contrato común: el servidor elige al ganador y lo
  difunde por SSE; todos los clientes muestran al mismo ganador, respetan la
  duración del giro y el tiempo restante en llegadas tardías, y el resultado
  final muestra solo la foto grande y el nombre del killer.
- Los estilos respetan el modo overlay: fondo transparente, sin panel ni
  controles, oculto hasta que empieza un giro, giro con clic en la escena o
  barra espaciadora, y sonidos solo en el overlay.
- Mantener Lootbox como comportamiento por defecto; estados viejos sin
  `design` cargan como Lootbox.

## No objetivos

- Estilo de **Caja** (descartado por el usuario).
- Diseños distintos para la ventana y el overlay (es un único ajuste).
- Selector de estilo en la barra principal fuera de **Ajustes**.
- Sonidos, duración de giro o tiempos de revelado propios por estilo.
- Temas de color, fuentes o imágenes personalizadas por el usuario.
- Cambiar la lógica de selección, la lista, el servidor de estado o el
  instalador.

## Enfoques considerados

- **A. `design` en `Settings` + una escena activa con handle común (elegido).**
  El diseño es un ajuste persistido más (`StoredSettings`/`Settings`), viaja
  en `AppSnapshot` y por SSE; `App` monta la escena del diseño activo
  (`LootReel`, `CardsStage`, `SlotMachineStage`) con el mismo handle
  (`spinTo`, `centerOn`) y props (`killers`, `portraits`, `onClick`, `onSpeed`).
  La ventana y el overlay comparten ajuste y animación sin lógica duplicada.
- **B. Diseño como estado	local solo de la ventana.** Rechazado: el overlay
  no coincidiría con la ventana y se perdería al reiniciar.
- **C. Varias escenas montadas a la vez y ocultar con CSS.** Rechazado:
  animaciones y sonidos de más corriendo a la vez, más peso y estados
  duplicados.

## Diseño

### Ajuste y sincronización

- Nuevo tipo `SpinDesign = 'reel' | 'cards' | 'slots'`; valor por defecto
  `'reel'`. Etiquetas en **Ajustes**: **Lootbox**, **Cartas**,
  **Tragamonedas**.
- `StoredSettings` añade `design: SpinDesign | null` y `Settings` añade
  `design: SpinDesign`. `shared/settings.ts`: `DEFAULT_DESIGN = 'reel'`,
  `isValidDesign`, parseo de `design` inválido/ausente → `null`, y
  `effectiveSettings` → `stored.design ?? 'reel'`.
- `server/api.ts` (`parseSettingsPatch`) acepta `design` validándolo; un valor
  inválido responde 400 `{ error: 'Ajustes inválidos' }` como el resto.
  `service.updateSettings` y la persistencia no necesitan lógica nueva.
- **Ajustes → Diseño**: nueva sección con tres opciones tipo radio/segmentado
  (misma línea visual que otras secciones del menú), un texto breve del tipo
  «Elige cómo se ve el sorteo en la ventana y en el overlay.» Al pulsar una
  opción se llama a `onSettings({ design })` y se guarda de inmediato.
- `App`: el diseño activo (`activeDesign`) sigue a `snapshot.settings.design`;
  si el ajuste cambia mientras hay un giro en curso, el cambio visual se
  aplica al terminar el giro (la escena actual termina su animación y el
  overlay no se reinicia). En reposo el cambio es inmediato en ventana y
  overlay.
- `SettingsMenu` recibe el diseño actual desde `snapshot.settings.design` y no
  necesita props nuevas.

### Contrato común de escenas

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

- `LootReel` ya cumple este contrato (se mantiene tal cual, incluido su
  `onTick` opcional); `CardsStage` y `SlotMachineStage` lo implementan.
- `spinTo(winner, durationMs, onDone)`: anima durante `durationMs` (si es
  `<= 0`, salta al resultado y llama `onDone()` una vez), termina mostrando al
  ganador y llama `onDone()` una sola vez. Un nuevo `spinTo`, `centerOn` o el
  desmontaje cancela la animación en curso sin llamar `onDone`.
- `centerOn(winner)`: cancela animación y deja la escena en reposo mostrando
  al ganador indicado (o el primero de la lista si no está); lista vacía →
  estado vacío.
- `onSpeed(speed)` se llama en cada fotograma con la velocidad normalizada
  (`1` al arrancar → `0` al frenar, p. ej. `(1 - t) ** 3`) para que el sonido
  del giro funcione igual que en Lootbox, y con `0` al terminar.
- `onClick` se conecta a la raíz de la escena para girar en overlay.
- Mientras se gira, la escena no muestra el resaltado de ganador; en reposo
  sí (tarjeta/línea dorada con glow). Los cambios de lista durante el giro se
  difieren hasta el final (mismo comportamiento que Lootbox).

### Estilo Cartas

- Escena: abanico de **5 cartas** (2 a la izquierda, 2 a la derecha, 1 en el
  centro) sobre fondo oscuro con viñeta roja. Reverso de carta oscuro con
  patrón y borde dorado tenue; la carta central en reposo va boca arriba con
  foto + nombre del killer, borde dorado y glow.
- Reposo: carta central boca arriba con el ganador (o el primero de la lista);
  laterales boca abajo. Lista vacía: cartas boca abajo / estado vacío.
- Giro: las cartas se barajan y oscilan (posiciones/ángulos) mientras la carta
  central va cambiando de retrato rápidamente y frenando con easing; al
  terminal se asienta boca arriba en el ganador con un destello dorado y las
  laterales se acomodan. La duración total es `durationMs`; `onSpeed` refleja
  el frenado.
- El resultado grande (foto + nombre, sin "GANADOR") sigue siendo el
  `WinnerReveal` compartido debajo de la escena.
- Lógica pura extraíble (p. ej. `src/cards.ts`): secuencia/ángulos de las
  cartas en función del progreso y helper de retrato; testeable sin DOM.

### Estilo Tragamonedas

- Escena: máquina de **3 carriles verticales** con marco oscuro y detalles
  dorados y una **línea de pago** horizontal dorada en el centro. En reposo
  los tres carriles muestran al ganador alineado en la fila central, con
  marco dorado y glow sobre la línea. Lista vacía: carriles vacíos/estado
  vacío.
- Giro: cada carril recorre verticalmente una tira de retratos repetida y se
  detiene de izquierda a derecha en fracciones escalonadas de la duración
  (p. ej. 55 %, 78 %, 100 %); los tres terminan alineados con el ganador en la
  fila central. Al completarse se enciende la línea de pago/glow y se llama
  `onDone()`.
- Si el evento llega tarde (`durationMs` restante menor), la animación se
  escala a ese tiempo y los carriles siguen parando de izquierda a derecha;
  si ya expiró, se salta directamente al ganador.
- `onSpeed` se llama por fotograma con una velocidad global decreciente
  coherente con el carril que aún se mueve y `0` al terminar.
- Lógica pura extraíble (p. ej. `src/slots.ts`): construcción de la tira de
  cada carril, índice/offset vertical que centra al ganador y fracción de
  parada por carril; testeable sin DOM.

### Overlay y estilos visuales

- Se añaden reglas `html.overlay` para las escenas nuevas (fondo/bordes
  transparentes) de modo que el overlay siga siendo transparente en los tres
  diseños.
- El overlay sigue oculto en reposo (`overlay-hidden`) y aparece al empezar un
  giro; en overlay se gira con clic en la escena (cada escena conecta
  `onClick`) o con la barra espaciadora.
- Se mantienen la fuente Pirata One, la paleta oscura con acentos `#f0b24a` y
  las tarjetas con retrato/placeholder de iniciales de `KillerCard` cuando
  aplique.
- El reveal grande inferior (`WinnerReveal`) no cambia: solo foto y nombre.

### Tests

- `shared/settings` (en `test/store.test.ts`/`service.test.ts`/`server.test.ts`
  y/o pruebas nuevas): `design` por defecto `'reel'`, parseo de válidos
  (`'reel' | 'cards' | 'slots'`), inválidos → `null`, persistencia y snapshot
  con `design`, POST `/api/settings {design}` guarda y difunde, valores
  inválidos → 400, estado viejo sin `design` → `'reel'`. Actualizar los
  objetos `settings` esperados en tests existentes para incluir
  `design: 'reel'` / `design: null`.
- Helpers puros de Cartas y Tragamonedas: secuencia/posiciones y offsets
  centrados para cualquier número de killers (1, 3, 45), alineación de los 3
  carriles en el ganador, fracciones de parada, listas vacías.
- Componentes `CardsStage` y `SlotMachineStage` (jsdom + rAF simulado):
  reposo con ganador (carta central boca arriba / tres carriles alineados con
  el ganador), `spinTo` termina en el ganador y llama `onDone` una vez,
  `centerOn` cancela un giro en curso sin llamar `onDone`, `durationMs <= 0`
  salta al resultado, `onSpeed` se llama con valores decrecientes y termina en
  0, `onClick` en la raíz dispara el callback, resaltado dorado en reposo y
  ausente durante el giro.
- `App`/`SettingsMenu`: por defecto se monta Lootbox; al elegir **Cartas** o
  **Tragamonedas** en Ajustes se envía `{ design }` a `/api/settings` y se
  monta la escena correspondiente; un snapshot/evento `state` con otro diseño
  cambia la escena en ventana y overlay; cambio de diseño a mitad de giro se
  aplica al terminar; clic en la escena en overlay gira para cada diseño; los
  tests existentes se actualizan con `design: 'reel'` en sus snapshots.
- `README`: añadir en la sección de **Ajustes** la opción **Diseño**
  (Lootbox, Cartas, Tragamonedas) y que el overlay usa el mismo diseño
  elegido.

## Lo que queda al builder

- Valores finos de CSS y tiempos: tamaño de cartas, ángulos del abanico,
  colores de reverso, tamaño de carriles, separación entre paradas, número de
  ciclos de las tiras y detalles de la línea de pago.
- Nombres exactos de helpers puros y componentes (`CardsStage`,
  `SlotMachineStage`, `src/cards.ts`, `src/slots.ts` son orientativos).
- Estrategia de tests de animación con rAF simulado y valores concretos de
  los helpers.
