# Entity Roulette

Reel animado tipo apertura de caja (lootbox) para elegir un killer aleatorio de Dead by Daylight en streams, que muestra la foto y el nombre de cada killer. Funciona como app de escritorio (Electron) y como app web local, con una lista de killers obtenida automáticamente, editable y persistente, y un overlay transparente usable como fuente de navegador en OBS.

## Requisitos

- Windows x64
- Node.js >= 22
- npm

## Instalación

```bash
npm install
```

Si npm bloquea el script de instalación de Electron (política `allowScripts` de npm 12), aprueba y reconstruye Electron:

```bash
npm install-scripts approve electron
npm rebuild electron
```

## Scripts

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Servidor de desarrollo Vite en `http://127.0.0.1:5173` (incluye `/api/*`). |
| `npm run dev:electron` | Abre la ventana de Electron cargando la UI desde el servidor de desarrollo Vite. |
| `npm start` | Compila la UI y el proceso principal, y abre la app de escritorio. |
| `npm run build` | Compila la UI (`vite build`) y el proceso principal (`esbuild`). |
| `npm run build:node` | Compila solo el proceso principal de Electron (paso interno del build). |
| `npm run typecheck` | Comprobación de tipos TypeScript. |
| `npm test` | Ejecuta las pruebas con Vitest. |
| `npm run fetch:killers` | Actualiza `data/killers.json` desde `dbd.tricky.lol` (admite `--dry-run` y `--from <archivo>`). |
| `npm run fetch:portraits` | Descarga los retratos de los killers desde la wiki y actualiza `public/portraits/index.json`; reanuda si se corta. |
| `npm run dist` | Genera el instalador NSIS para Windows x64 en `release/`. |
| `npm run release` | Genera el instalador y lo publica como Release en GitHub (necesita `GH_TOKEN`). |

## Uso

1. Abre la app con `npm start` (o el instalador generado).
2. La ventana carga la interfaz servida por el servidor local en `http://127.0.0.1:5173/` (o el siguiente puerto libre entre 5173 y 5183).
3. Pulsa **Girar** (o la barra espaciadora) para elegir un killer aleatorio. Cada giro recorre al menos 50 tarjetas hacia adelante antes de frenar en el ganador. El reel recorre las tarjetas con la foto y el nombre de cada killer, y el resultado muestra solo la foto grande y el nombre del ganador. Los giros se sincronizan con el overlay mediante SSE.
4. Con el botón **Ajustes** (arriba a la derecha) abres el menú, donde puedes:
   - Elegir cuánto tiempo se ve el ganador en OBS (5, 10, 20 o 30 segundos, o siempre).
   - Ajustar el volumen de los sonidos del overlay (0 = silencio) y oírlo con **Probar**.
   - Cambiar la duración del giro (de 2 a 15 segundos).
   - Sacar o volver a meter killers tocando su retrato, buscar por nombre, añadir killers personalizados y restaurar la lista original.
   - Copiar la URL del overlay.

El estado se guarda en `state.json` dentro de la carpeta de datos de usuario de Electron (`userData`), por lo que las ediciones y la última lista remota sobreviven al cierre y se mantienen aunque cambie el puerto. En desarrollo (`npm run dev`) el estado se guarda en `.dev-state/state.json`.

### Overlay para OBS

1. Abre la app.
2. Copia la URL del overlay que muestra el panel (o usa `http://127.0.0.1:5173/?overlay=1`).
3. En OBS añade una fuente **Navegador** con esa URL.
4. Usa un tamaño de por ejemplo 500×500, marca **Fondo transparente** y activa **Actualizar cuando esté activa**.

El overlay muestra únicamente el reel y el resultado, sin panel, botones ni fondo, con `html`/`body` transparentes. En reposo no muestra nada: aparece al empezar un giro, con el reel fijo arriba y el ganador debajo, y se oculta cuando pasa el tiempo visible elegido en **Ajustes** (10 segundos por defecto). Con la opción **Siempre**, el ganador se queda en pantalla hasta el siguiente giro.

El overlay tiene sonido, siempre el mismo: una música de ambiente de terror que entra con un fundido al empezar el giro y se apaga en su último tramo, y un golpe musical de unos 4 segundos al revelar al ganador. No hay sonido por tarjeta y los sonidos no se pueden cambiar desde la app; están en `public/sounds/` (`giro.wav` y `ganador.wav`). Son recortes de «Creepy» de TokyoGeisha (CC0) y «Haunted Woods (Horror Drone)» de Michael Klier (CC-BY-SA 3.0), ambos de OpenGameArt; los créditos completos están en `public/sounds/CREDITOS.md`. El nombre del ganador, los nombres de las tarjetas del reel y el botón **Girar** usan la fuente Pirata One, de Rodrigo Fuenzalida y Nicolás Massi, con licencia SIL Open Font License 1.1 (`public/fonts/PirataOne-OFL.txt`). **Probar** reproduce un giro de muestra completo. Suenan solo en el overlay, no en la ventana de la app, para que no se oigan dos veces en el stream. Para mezclarlos en OBS, marca **Controlar audio mediante OBS** en las propiedades de la fuente Navegador; aparecerá en el mezclador de audio como una fuente más. Se abre sin token, por lo que la URL es estable. En el overlay se puede girar haciendo clic en el reel o pulsando la barra espaciadora. Si el puerto 5173 estaba ocupado y la app usa otro, utiliza la URL exacta que muestra la app. El overlay requiere que la app esté abierta.

## Retratos de killers

Los retratos se empaquetan en `public/portraits/` junto con `public/portraits/index.json`, por lo que se sirven localmente y la app funciona sin conexión sin pedir imágenes a la red en tiempo de ejecución. Si un killer nuevo todavía no tiene retrato, su tarjeta y el resultado muestran un placeholder con sus iniciales hasta que ejecutes `npm run fetch:portraits` para descargar los retratos disponibles y actualizar el índice.

Los retratos son assets de Dead by Daylight Wiki (`deadbydaylight.wiki.gg`) y del juego, incluidos para uso offline. Este es un proyecto fan sin afiliación con Behaviour Interactive. Crédito a [Dead by Daylight Wiki](https://deadbydaylight.wiki.gg).

## Lista automática y ediciones

La lista efectiva se calcula como `(remota ∪ personalizados) − quitados`, normalizando los nombres con `trim().toLowerCase()`.

Orden de resolución de la lista:

1. **Remota:** se consulta `https://dbd.tricky.lol/api/characters` en segundo plano. La UI pinta de inmediato con la última lista guardada o la semilla y se actualiza sola si la API responde. Una respuesta inválida (menos de 20 killers) nunca reemplaza una lista válida.
2. **Última lista guardada:** si la API falla o no hay red, se usa la última lista remota válida persistida en `state.json`.
3. **Semilla:** si no hay lista guardada, se usa `data/killers.json`.

Las ediciones (añadir/quitar/restaurar) y los ajustes del menú se aplican sobre esa lista y se persisten en `state.json`.

### Nota de bootstrap

Si `data/killers.json` se escribió a mano, ejecuta `npm run fetch:killers` con conexión para regenerarla desde la fuente oficial. El script valida que haya al menos 20 killers y no toca el archivo si falla.

## Instalador

```bash
npm run dist
```

Genera un instalador NSIS para Windows x64 en `release/` (por ejemplo `release/Entity Roulette Setup 1.0.1.exe`). El instalador no está firmado, por lo que Windows SmartScreen puede mostrar un aviso; elige **Más información → Ejecutar de todas formas** si confías en el origen.

## Actualizaciones automáticas

La app instalada busca versiones nuevas en las [Releases de GitHub](https://github.com/JuanbyJuan4/entity-roulette/releases) al abrirse y cada 4 horas. Si encuentra una, la descarga en segundo plano y muestra un aviso con el botón **Reiniciar y actualizar**. Si no se pulsa, la versión nueva se instala al cerrar la app. Los ajustes y la lista de killers de cada persona se conservan. Las actualizaciones solo funcionan con el repositorio público; al desarrollar (`npm start`, `npm run dev`) no se busca nada. La versión instalada aparece al final del menú **Ajustes**.

Para publicar una versión nueva:

1. Sube el número de `version` en `package.json` (por ejemplo, de `1.0.0` a `1.1.0`). Las apps instaladas solo se actualizan si la versión publicada es mayor que la suya.
2. Crea un token de GitHub con permiso de escritura sobre el contenido de este repositorio (un *fine-grained token* con **Contents: Read and write** basta) y guárdalo solo en la terminal, nunca en el proyecto:

   ```powershell
   $env:GH_TOKEN = "<tu token>"
   ```

3. Publica:

   ```bash
   npm run release
   ```

   El comando compila, genera el instalador y crea la Release `v1.1.0` en GitHub con el instalador, su `.blockmap` y `latest.yml`, que es el archivo que leen las apps instaladas para saber si hay una versión nueva.

Para compartir la app con alguien por primera vez, pásale el enlace a la [última Release](https://github.com/JuanbyJuan4/entity-roulette/releases/latest) y que descargue el archivo `Entity-Roulette-Setup-<versión>.exe`. A partir de ahí se actualiza sola.
