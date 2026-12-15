# IA del mundo (gasto bajo)

Además de los enanos, el mundo puede pedirle al modelo unas pocas cosas por día: la entrada diaria de la crónica del mundo, el resumen de la semana y el nombre de cada obra maestra. Las contesta `agents/mundo.js`, que corre en la misma app que los enanos (`agents/inicio.js` arranca los dos) y tiene **su propio tope diario**, aparte del de los enanos.

Está apagada hasta que el dueño del juego la prenda. Sin ella, el mundo sigue igual: las obras maestras reciben un nombre por regla y la crónica del mundo no se escribe.

## Cómo prenderla

1. Generar un valor al azar de 24 caracteres o más (por ejemplo `openssl rand -hex 24`).
2. Guardarlo como secreto `NARRATOR_TOKEN` con el **mismo valor** en las dos apps: la del mundo y la de los enanos.
3. Volver a publicar la app de los enanos para que arranque con `agents/inicio.js`.

Con un valor distinto en cada app, la IA del mundo no contesta y el mundo usa sus reglas.

## Gasto y tope

- `MUNDO_MAX_CALLS_PER_DAY` (default 30): tope total por día. Por tipo: 2 crónicas, 1 resumen y 6 obras.
- Uso esperado: 1 crónica por día con Haiku (unos 2.000 tokens de entrada y 400 de salida, ~USD 0,0004), hasta 6 nombres de obra (~USD 0,0001 cada uno) y 1 resumen por semana con Sonnet (~USD 0,013). Unos **USD 0,10 por mes**; con todos los cupos llenos todos los días, menos de USD 0,50.
- En los logs: cada llamada deja una línea `[uso-mundo]`, cada hora sale el total del día y al cambiar el día una línea `[presupuesto-mundo]`. El registro del día queda en `STATE_DIR/uso-mundo.json`.
