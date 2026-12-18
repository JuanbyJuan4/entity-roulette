# Rediseño: ruleta → reel de lootbox con fotos de killers

Fecha: 2026-12-18
Estado: pendiente de aprobación
Sustituye (solo en lo que toca): la UI de ruleta canvas y el giro por rotación
de `docs/superpowers/specs/2026-12-17-ruleta-dbd-design.md`. El resto del
diseño original (servidor local, estado, lista remota, ediciones, overlay OBS,
Electron, instalador) sigue vigente.

## Intención y por qué

Al streamer le gusta la app, pero la ruleta circular no es el estilo que
quiere para el stream: prefiere algo tipo **lootbox / apertura de caja** y que
el resultado muestre la **foto y el nombre del killer**. Eligió el mockup
**A: reel horizontal tipo caja de CS:GO** entre tres opciones mostradas en el
navegador.

## Objetivos

- Sustituir la rueda circular por un **reel horizontal de tarjetas** con la
  foto de cada killer, que rueda rápido, frena y se detiene centrando al
  ganador bajo un marcador dorado con brillo.
- Mostrar siempre al elegido con **foto grande + nombre en grande** (tarjeta
  destacada con marco/brillo dorado, sin etiqueta tipo "GANADOR": solo la
  foto y el nombre del killer), y mantener al último elegido visible en
  reposo.
- Incluir las **fotos de los 45 killers actuales** empaquetadas en la app
  (funciona offline y en OBS sin depender de internet), con un **placeholder**
  para killers personalizados o sin foto.
- Mantener todo lo demás: lista automática/editable, persistencia, overlay
  transparente `/?overlay=1`, un solo camino de giro por SSE, Electron e
  instalador.
- Corregir de paso el bug residual del guard de giro: si el `POST /api/spin`
  tiene éxito pero el evento SSE `spin` no llega, el botón no debe quedar
  muerto.

## No objetivos

- No elegir survivor/mapa/perks ni sonidos.
- No subir fotos propias para killers personalizados (placeholder por ahora).
- No cambiar el servidor de estado ni la fuente de la lista de killers.
- No rehacer el panel de gestión salvo los ajustes visuales mínimos.

## Enfoques considerados

- **A. Reel horizontal tipo caja de CS:GO (elegido).** Cinta de tarjetas con
  fotos que se desplaza y frena centrando al ganador; marcador vertical con
  flechas y brillo; después tarjeta grande con foto y nombre. Es el más
  reconocible como "lootbox" y el que mejor luce en horizontal (stream/OBS).
- **B. Caja que se abre.** Caja que tiembla, se abre con rayos y revela una
  tarjeta. Más suspense, pero no hay "tirada" visible y el resultado depende
  de una animación más larga.
- **C. Sobre de cartas.** Varias cartas se barajan y una se voltea. Bonito,
  pero menos lootbox y con menos sensación de azar entre muchos killers.

## Diseño

### Visual

- Paleta oscura DBD: fondo casi negro con viñeta roja, acentos ámbar/dorado
  (`#f0b24a`), texto claro. Sin fuentes ni imágenes externas en runtime.
- **Reel**: viewport horizontal de tarjetas verticales (~16:11) con retrato
  del killer y su nombre debajo; se ve una fila de ~5–7 tarjetas. Marcador
  central vertical dorado con triángulos arriba/abajo y resplandor.
- **Tarjeta**: foto del killer (retrato) sobre fondo oscuro con borde
  dorado tenue; nombre en una banda inferior (recortado con elipsis si es
  muy largo). Sin foto → placeholder de misma forma con iniciales del nombre
  y estilo oscuro/dorado.
- **Reveal del ganador**: cuando el reel se detiene, la tarjeta ganadora queda
  centrada con borde dorado y glow, y aparece/refuerza el reveal: retrato
  grande (~220–260 px de alto) y el nombre del killer en grande
  (`clamp(2rem, 5vw, 4rem)`, bold), sin ninguna etiqueta de "GANADOR" ni
  texto extra.
- **Reposo**: si hay `lastSpin`, se muestra el último resultado (tarjeta y
  nombre) sin animación; si no hay ninguno, el reel se muestra estático
  centrado en la lista.
- **Overlay (`/?overlay=1`)**: fondo transparente; solo reel + ganador
  (foto/nombre). Sin panel, botón ni contador. Los errores no se muestran
  sobre el stream (solo en la ventana de control). En overlay se puede girar
  con clic en el reel o barra espaciadora, igual que antes.
- **0 killers**: botón deshabilitado, reel con placeholder y mensaje "Agrega
  al menos 2 killers". **1 killer**: permitido, siempre sale ese.

### Animación y sincronización

- El servidor sigue siendo la única ruta de giro: `POST /api/spin` elige
  `winnerIndex` con `pickIndex`, arma `SpinEvent` y lo difunde por SSE.
- `SpinEvent` pasa a `{ spinId, winner, winnerIndex, durationMs, startedAt }`
  (se elimina `rotation`, que solo tenía sentido para la rueda). `lastSpin`
  persistido usa la misma forma; estados viejos con `rotation` se aceptan y se
  normalizan sin romper la carga.
- **Animación del reel (cliente)**, determinista a partir de `winnerIndex` y
  la lista:
  - Se arma una cinta de al menos ~60 tarjetas repitiendo la lista en ciclos;
    el ganador se coloca en un índice objetivo conocido (p. ej. ciclo 4 +
    `winnerIndex`), de modo que todos los clientes calculan el mismo destino.
  - Desplazamiento horizontal desde la posición actual hasta el destino con
    `easeOutCubic` durante `durationMs` (~4 s); al terminar, la tarjeta
    ganadora queda centrada y se revela el panel grande.
  - El desplazamiento se hace con `transform: translate3d` sobre la cinta
    (DOM/CSS, sin canvas), con `requestAnimationFrame`.
  - Si el evento `spin` llega tarde (`elapsed = ahora - startedAt`), se anima
    solo el tiempo restante; si ya expiró, se salta directo al resultado.
  - Cambios de lista durante un giro se difieren hasta que termina (como
    antes).
- **Guard de giro corregido**: `handleSpin` se bloquea mientras hay un POST en
  curso (`pending`) o un giro animándose (`spinning`); `pending` se libera
  siempre al resolverse el POST (éxito o error), y `spinning` al terminar la
  animación o al llegar un `spin` que ya expiró. Si el SSE se pierde, el
  botón se recupera al resolverse el POST (sin deadlock). Barra espaciadora
  ignora cuando la lista está vacía y cuando el foco está en inputs o
  botones.

### Fotos de killers

- Las fotos son **assets estáticos empaquetados**: `public/portraits/` (copiado
  a `dist/portraits/` en el build) + `public/portraits/index.json` con el mapa
  `nombre normalizado → /portraits/<archivo>`. La UI carga el índice una vez
  (fetch a `/portraits/index.json`); si falla o no hay entrada, usa el
  placeholder. No cambia el contrato del servidor ni el estado.
- Script nuevo `npm run fetch:portraits` (`scripts/fetch-portraits.ts`): lee
  `data/killers.json`, resuelve y descarga el retrato de cada killer desde la
  Dead by Daylight Wiki (`deadbydaylight.wiki.gg`, API MediaWiki + descarga de
  archivo) con User-Agent personalizado, throttling/backoff y reanudación
  (no vuelve a descargar lo que ya existe); escribe los archivos y
  `index.json`. Los archivos descargados se commitean al repo para que la app
  funcione offline.
- Los retratos son propiedad de Behaviour Interactive / wiki; se documenta en
  el README que es un proyecto fan sin afiliación y que las imágenes se usan
  solo para mostrar los killers en el stream.
- Los nombres del índice se normalizan (`trim().toLowerCase()`), así que
  mayúsculas/espacios no afectan la búsqueda.

### Código afectado (orientativo)

- `shared/types.ts`: `SpinEvent` sin `rotation`.
- `shared/roulette.ts`: quedan `pickIndex` y `easeOutCubic`; se eliminan
  `POINTER_ANGLE`, `sectorCenter` y `targetRotation` (y sus tests).
- `server/service.ts` y `server/store.ts`: dejan de calcular/validar
  `rotation`.
- `src/components/Wheel.tsx` se reemplaza por componentes del reel
  (`LootReel`/`KillerCard` y un módulo puro para el layout/offset de la
  cinta); `src/App.tsx`, `src/styles.css` y tests se actualizan.
- `public/portraits/` + `index.json`, `scripts/fetch-portraits.ts`,
  `package.json` (script `fetch:portraits`), `README.md`.
- Tests: matemática del reel (índice objetivo, offset centrado, fallback),
  componentes (tarjeta con foto/placeholder, reveal de ganador), App (giro por
  SSE, llegada tardía, overlay sin panel/errores, guard que se recupera si no
  llega SSE), servidor/servicio con el nuevo `SpinEvent`.

## Lo que queda al builder

- Valores exactos de tamaños, tiempos de revelado, número de ciclos de la
  cinta y detalles finos de CSS/animación.
- Estrategia concreta de resolución de nombres de archivo en la wiki para
  killers cuyo retrato no siga el patrón `KNN_<id>_Portrait.png` (usar
  búsqueda de archivos de la API), y cuántos reintentos/esperas usar.
- Estructura exacta de componentes y helpers puros.
