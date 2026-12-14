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
