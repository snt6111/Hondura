# IA del mundo (gasto bajo)

Además de los enanos, el mundo puede pedirle al modelo unas pocas cosas por día: la entrada diaria de la crónica del mundo, el resumen de la semana, el nombre de cada obra maestra, la decisión diaria de cada líder de pueblo (regalo, caravana, amenaza o tributo), la respuesta a los enviados de las fortalezas y la reacción de un enano que cae en crisis. Las contesta `agents/mundo.js`, que corre en la misma app que los enanos (`agents/inicio.js` arranca los dos) y tiene **su propio tope diario**, aparte del de los enanos.

Está apagada hasta que el dueño del juego la prenda. Sin ella, el mundo usa reglas: las obras maestras reciben un nombre por regla, los enviados reciben una respuesta por regla (según la relación), la reacción a una crisis sale al azar, y la crónica del mundo y las decisiones diarias de los líderes no ocurren.

Los reinos de la colonia (`agents/reino.js`) no usan nada de esto: sus seguidores trabajan por reglas y sus reyes gastan del tope de los enanos.

## Cómo prenderla

1. Generar un valor al azar de 24 caracteres o más (por ejemplo `openssl rand -hex 24`).
2. Guardarlo como secreto `NARRATOR_TOKEN` con el **mismo valor** en las dos apps: la del mundo y la de los enanos.
3. Volver a publicar la app de los enanos para que arranque con `agents/inicio.js`.

Con un valor distinto en cada app, la IA del mundo no contesta y el mundo usa sus reglas.

## Gasto y tope

- `MUNDO_MAX_CALLS_PER_DAY` (default 40): tope total por día. Por tipo: 2 crónicas, 1 resumen, 6 obras, 4 decisiones de líderes, 6 embajadas y 20 crisis.
- Uso esperado: 1 crónica por día con Haiku (unos 2.000 tokens de entrada y 400 de salida, ~USD 0,0004), hasta 6 nombres de obra, 3 decisiones de líderes, algunas embajadas y crisis (~USD 0,0001 cada una) y 1 resumen por semana con Sonnet (~USD 0,013). Unos **USD 0,15 por mes**; con todos los cupos llenos todos los días, menos de USD 0,60.
- En los logs: cada llamada deja una línea `[uso-mundo]`, cada hora sale el total del día y al cambiar el día una línea `[presupuesto-mundo]`. El registro del día queda en `STATE_DIR/uso-mundo.json`.
