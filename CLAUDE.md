# Hondura (Sansueña Store)

## Gasto en la API de Anthropic

Los enanos de `agents/` llaman al modelo, y eso cuesta plata todos los días. Para que el gasto no suba sin que nadie lo note:

- Toda PR que toque los enanos, las llamadas a la API, los prompts, la frecuencia de las decisiones o el tope diario (`MAX_CALLS_PER_DAY` en `fly.agents.toml`) tiene que decir en su descripción:
  - cuánto estima que cambia el gasto por mes, en USD, y con qué cuenta (llamadas por día × costo por llamada);
  - qué parte del tope diario usa la colonia y si queda la reserva del 15 % para urgencias.
- Cuando haya datos del registro (las líneas `[uso]` y `[presupuesto]` de la app de los enanos), revisalos y compará con la estimación. Si no hay datos todavía, decilo.
- El tope diario no se cambia sin que lo apruebe el dueño del juego.
- `node src/selftest.js` vigila el tamaño de lo que percibe cada enano y de la parte fija del prompt: no subas esos topes para que una PR pase.

Referencia (Haiku 5.5, USD por millón de tokens): entrada 0,10; escritura de caché de 1 hora 0,20; lectura de caché 0,01; salida 0,50. Una decisión típica sale unos USD 0,0005.

## Todo lo que entra al mundo tiene que servir

Regla del dueño del juego: no se agregan cosas sueltas. Cada elemento nuevo del mundo (estructura, objeto, receta, terreno, criatura, acción o regla) tiene que tener una función para los enanos, y los enanos tienen que poder entenderlo y usarlo. Toda PR que agregue o cambie algo del mundo tiene que cumplir esto:

- **Dice para qué sirve, donde el enano lo lee.** Las estructuras llevan `use` en `STRUCTURES` (`src/world.js`), y eso llega al catálogo de los enanos por `structuresBrief` (`agents/catalogo.js`). Lo que se ve en el mapa va en `LEGEND`. Las acciones lo explican en su descripción (`src/actions.js`) y en `AGENTS.md`. Si se agrega un tipo nuevo de cosa que no tiene un lugar así, se le arma uno.
- **Una prueba que falle si falta.** En `src/selftest.js`, como la que exige que cada estructura tenga `use`. Un elemento sin su "para qué" no pasa las pruebas.
- **Un resultado que diga la causa.** Cuando el enano lo usa mal o no puede usarlo, el mensaje dice por qué y qué hacer (por ejemplo: "el cofre tiene cosas adentro: vacialo primero con withdraw"), no un "no se puede".
- **Su ficha del manual, si es una situación que el enano tiene que reconocer** (`agents/fichas.js`): una línea corta que aparece solo cuando hace falta.
- **Una regla en el piloto o el capataz, si es algo que conviene hacer sin pensar** (`agents/piloto.js`, `agents/capataz.js`), para que no dependa de que el modelo se acuerde.
- **Una forma de saber si lo usan:** un evento con `emit` o una línea en el registro, para ver después si los enanos lo usan de verdad.
- **Un costo o una desventaja.** Usarlo tiene que ser una decisión y no algo automático: cuesta materiales, tiempo o riesgo, o tiene algo en contra (por ejemplo, la puerta frena a las criaturas pero se rompe y hay que fabricarla con tablas).
- **Se conecta con al menos otra parte del mundo**, como el terreno, el refugio, la comida, el clima, el comercio, las criaturas o la fortaleza, para que no quede como una pieza aislada.
- **Su gasto en decisiones de IA se estima antes de sumarlo.** Si agrega texto a lo que lee el enano, o lo hace pensar más seguido, la PR hace la cuenta como pide la sección "Gasto en la API de Anthropic" de arriba.

**Los documentos del juego se actualizan en la misma PR.** Son el registro de todo lo que se va haciendo y tienen que quedar al día con cada cambio:

- `AGENTS.md`: la guía que leen los enanos y los agentes de afuera (acciones, reglas, qué significa cada cosa). Todo lo nuevo que un enano pueda usar va acá.
- `README.md`: qué es el juego y cómo se prueba.
- `deploy/OPERACION.md`: cómo está montado, secretos, topes, cómo actúan los enanos y la lista de PR pendientes.
- `deploy/ENANOS.md`: los enanos de Claude, su gasto y su memoria.
- `deploy/MUNDO.md`: la IA del mundo (crónica, líderes de los pueblos) y su tope.
- `deploy/FLY.md`: cómo se publica en Fly y cuánto cuesta.

Si algo que ya existe no cumple esto, en la misma PR que lo toca se le da una función o se saca. La descripción de la PR dice cómo lo aprende y lo usa un enano, y la regla de gasto de arriba sigue valiendo: si el texto nuevo agranda lo que lee el enano, se cuenta y se respetan los topes de `src/selftest.js`.
