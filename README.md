# Entity Roulette

Ruleta de killers de Dead by Daylight para streams: elige un killer aleatorio y muestra su foto y su nombre. Puedes ver el sorteo con tres diseños: **Lootbox** (reel animado tipo apertura de caja), **Cartas** y **Tragamonedas**; el sorteo y el resultado con foto + nombre son los mismos. Se integra con OBS como un overlay transparente.

## Descarga e instalación

- Requisitos: **Windows x64**. No necesitas instalar nada más.
- Descarga el instalador desde la [última Release](https://github.com/JuanbyJuan4/entity-roulette/releases/latest): archivo `Entity-Roulette-Setup-<versión>.exe`.
- Ejecuta el instalador y sigue los pasos. El instalador no está firmado, así que Windows SmartScreen puede mostrar un aviso; elige **Más información → Ejecutar de todas formas** si confías en el origen.
- Abre **Entity Roulette** desde el menú Inicio.

### Actualizaciones automáticas

La app busca versiones nuevas en las [Releases de GitHub](https://github.com/JuanbyJuan4/entity-roulette/releases) al abrirse y cada 4 horas. Si encuentra una, la descarga en segundo plano y muestra un aviso con el botón **Reiniciar y actualizar**. Si no lo pulsas, la versión nueva se instala al cerrar la app. Tus ajustes y tu lista de killers se conservan. La versión instalada aparece en **Ajustes**.

## Cómo se usa

1. Pulsa **Girar** o la **barra espaciadora**.
2. La escena del diseño elegido recorre las tarjetas con la foto y el nombre de los killers, frena y se detiene en el elegido.
3. El resultado muestra la **foto grande y el nombre** del killer.

La lista de killers se actualiza automáticamente al abrir la app si hay conexión a internet. Si no hay conexión, se usa la última lista guardada o la lista incluida con la app. Tus cambios y ajustes se guardan y se conservan entre sesiones y actualizaciones. Si un killer nuevo todavía no tiene retrato, se muestra con sus iniciales.

### Menú Ajustes

Con el botón **Ajustes** (arriba a la derecha) puedes configurar:

- **Diseño:** elige entre **Lootbox** (reel tipo apertura de caja), **Cartas** y **Tragamonedas**. El diseño se usa a la vez en la ventana y en el overlay y se guarda con tus ajustes.
- **Overlay de OBS**
  - **Tiempo visible del ganador:** 5, 10, 20, 30 segundos o **Siempre** (10 s por defecto). Con **Siempre**, el ganador se queda en pantalla hasta el siguiente giro.
  - **Volumen de los sonidos:** de 0 % (silencio) a 100 %. El botón **Probar** reproduce un giro de muestra con el sonido del ganador.
  - **URL del overlay:** tiénela a mano para copiarla en OBS con el botón **Copiar**.
- **Giro**
  - **Duración del giro:** entre 2 y 15 segundos, con los botones − y +.
- **Killers**
  - Toca el retrato de un killer para sacarlo de la ruleta o volver a meterlo.
  - Usa **Buscar killer** para encontrarlo por nombre.
  - Añade un killer personalizado escribiendo su nombre y pulsando **Agregar**. Los personalizados se pueden borrar con la ×.
  - **Restaurar lista original** deshace tus cambios y vuelve a la lista completa.
  - La app indica si la lista es la oficial actualizada, la última lista guardada (sin conexión) o la lista incluida con la app.
- Al final del menú aparece la **versión instalada**.

Si dejas la ruleta sin ningún killer, **Girar** se desactiva hasta que vuelvas a activar alguno desde **Ajustes**.

## Overlay para OBS

1. Abre **Entity Roulette**.
2. Abre **Ajustes** y pulsa **Copiar** junto a la URL del overlay (también puedes usar `http://127.0.0.1:5173/?overlay=1`).
3. En OBS añade una fuente **Navegador** y pega la URL.
4. Ajusta el tamaño de la fuente a tu gusto; por ejemplo, **800 × 600**.
5. Marca **Fondo transparente** y activa **Actualizar cuando esté activa**.
6. Opcional: activa **Controlar audio mediante OBS** en las propiedades de la fuente para que los sonidos aparezcan en el mezclador de audio de OBS.

El overlay no muestra nada en reposo: al empezar un giro aparece la escena del diseño elegido y, debajo, el ganador con su foto y su nombre. El overlay usa el mismo diseño elegido en **Ajustes**. Se oculta cuando pasa el tiempo visible que hayas elegido en **Ajustes** (o permanece hasta el siguiente giro con la opción **Siempre**). No muestra panel, botones ni fondo.

- **Girar desde el overlay:** haz clic en la escena o pulsa la barra espaciadora.
- **Sonidos:** el overlay reproduce una música de ambiente de terror con un fundido al empezar el giro y un golpe musical al revelar al ganador. Suenan solo en el overlay (no en la ventana de la app) y su volumen se ajusta en **Ajustes**.
- **URL:** usa la URL exacta que muestra **Ajustes**. Si el puerto 5173 está ocupado, la app usa otro y la URL cambia. La URL es estable y no necesita token.
- El overlay requiere que la app esté abierta.

## Créditos y aviso

Este es un proyecto fan sin afiliación con Behaviour Interactive. Dead by Daylight y sus nombres e imágenes pertenecen a sus respectivos dueños.

- Retratos de killers: [Dead by Daylight Wiki](https://deadbydaylight.wiki.gg) y el juego, incluidos en la app para usarlos sin conexión.
- Sonidos: «Creepy» de TokyoGeisha (CC0) y «Haunted Woods (Horror Drone)» de Michael Klier (CC-BY-SA 3.0), de OpenGameArt. Créditos completos en `public/sounds/CREDITOS.md`.
- Fuente Pirata One, de Rodrigo Fuenzalida y Nicolás Massi, con licencia SIL Open Font License 1.1 (`public/fonts/PirataOne-OFL.txt`).

¿Encontraste un problema o tienes una sugerencia? Abre un [issue](https://github.com/JuanbyJuan4/entity-roulette/issues) en el repositorio.
