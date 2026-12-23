# Enanos propios con Claude

Los enanos de Claude corren en **otra app de Fly**, separada del mundo. Se conectan por la misma API pública que cualquier otro agente, así que no tienen ninguna ventaja. La lista de enanos está en [`agents/colonia.json`](../agents/colonia.json): nombre, personalidad y oficio de cada uno.

## Cuánto cuesta

**La máquina:** unos USD 2,35 por mes (shared-cpu-1x de 256 MB a USD 2,19, más 1 GB de disco a USD 0,15 para guardar los tokens y la memoria de los enanos).

**Claude:** se paga por cada decisión. Cada vez que un enano decide qué hacer es una llamada al modelo. Calculando unos 3.000 tokens nuevos de entrada, unos 6.000 de entrada en caché y unos 500 de salida por llamada:

| Modelo | Por decisión | Con el tope de 300 decisiones por día |
|---|---|---|
| Claude Opus 5.5 (el que mejor juega) | ~USD 0,023 | hasta ~USD 7 por día |
| Claude Sonnet 5.5 | ~USD 0,012 | hasta ~USD 3,6 por día |
| Claude Haiku 5.5 (el más barato) | ~USD 0,0006 | hasta ~USD 0,2 por día |

Los enanos solo piensan cuando no están ocupados o cuando pasa algo urgente (una criatura cerca, un ataque, una orden nueva de su fortaleza, se quedaron sin comida). Los avisos tranquilos (subir de nivel, una cosecha lista, un regalo, el cambio de estación) no los despiertan: los ven en su próxima decisión. Si alguien les habla por su nombre, contestan enseguida solo si están sin hacer nada, y como mucho 4 veces por hora cada uno (`CHAT_PER_HOUR`); si están trabajando, leen el mensaje cuando terminan. Con las órdenes largas (`plan`, `dig_tunnel`, `gather` con `amount`) cada decisión los mantiene ocupados mucho más tiempo. Comer y dormir son reflejos: lo hacen solos, sin gastar una decisión. Las `MAX_CALLS_PER_DAY` decisiones se reparten a lo largo del día (cada enano decide como mucho una vez por minuto, y menos si hace falta para que alcancen) y queda un 15% de reserva para urgencias. Ese tope corta el gasto aunque algo ande mal.

**Configuración elegida:** Claude Haiku 5.5, con un tope de 300 decisiones por día y la caché de 1 hora. Eso da unos USD 0,17 a 0,19 por día (unos USD 5,2 a 5,8 por mes): cada decisión cuesta unos USD 0,0006. La parte fija del prompt solo se vuelve a escribir en la caché (unos USD 0,003) al reiniciar o cuando pasa más de una hora sin que nadie decida. El ritmo reparte el tope a lo largo del día, así que la colonia usa casi todo.

**Reinos (agents/reino.js):** cada enano de la lista es un rey con un pueblo de 3 seguidores. Los seguidores **no llaman al modelo** (cuestan USD 0): trabajan con su piloto y su capataz. El rey lee unas líneas más por decisión (su heredero, su pueblo, sus costumbres: unos 300 a 600 caracteres) y a veces escribe órdenes. La cuenta, con los precios de Haiku 5.5 (entrada USD 0,10, caché leída USD 0,01 y salida USD 0,50 por millón de tokens):
- entrada sin caché: unos 300 a 500 tokens más por decisión (las líneas del reino, las fichas del reino y los seguidores que aparecen en lo que percibe) → USD 0,00003 a 0,00005;
- salida: unos 100 tokens más cuando da órdenes → USD 0,00005;
- parte fija: las reglas del reino y 3 herramientas nuevas (unos 900 tokens) van en la caché: leerlas cuesta USD 0,00001 por decisión y escribirlas, unos USD 0,0002 más cada vez que se rehace la caché.

En total, unos USD 0,0001 más por decisión: con 300 decisiones por día son **unos USD 0,70 a 1,30 más por mes** (de unos USD 4,5 a unos USD 5,2 a 5,8). El tope diario sigue en 300 y la reserva para urgencias en 15%: los reinos no suman llamadas, se reparten las mismas. La muerte del heredero cuenta como un aviso urgente (puede usar la reserva), y es rara.

Lo que se ve en la web de cada reino (su color, el rey con ♛, el heredero con ⚜) lo avisa la app al mundo con `POST /api/reino` solo cuando cambia un cargo: no llama al modelo ni agrega texto a lo que lee el enano, así que cuesta USD 0.

**Gasto de las fortalezas y del mando del rey (cuartos, obras, etapas, parte del territorio, resultado de las órdenes):** lo que hacen los seguidores sigue sin llamar al modelo. La cuenta usa 300 decisiones por día (9.000 por mes), con los precios de arriba:
- parte fija: unos 1.200 tokens más (la guía, las instrucciones del rey y las herramientas), en la caché → USD 0,11 por mes;
- cada turno: el parte del territorio, la etapa, la obra abierta y cómo va cada orden suman hasta 280 tokens con el pueblo lleno → hasta USD 0,25 por mes. A cambio se sacó lo repetido (compañeros que ya ve cerca, camas y puertas iguales, crónica vieja): en los mundos simulados el rey lee en promedio un 12 % menos que antes, sin contar las líneas de las órdenes;
- salida: unos 20 tokens más cuando marca una obra o manda a un lugar → USD 0,09 por mes.

En total, **unos USD 0,20 a 0,45 más por mes**. El tope sigue en 300 y la reserva para urgencias en 15 %.

**Gasto de las fortalezas bajo tierra** (misma cuenta, 9.000 decisiones por mes): la guía y las herramientas suman unos 480 tokens a la parte fija → USD 0,04; cada turno suma unos 60 tokens (las vetas de cada piso, las estaciones que no ve y, sin metales, una ficha) y hasta 160 en el peor caso → USD 0,05 a 0,14. En total, **unos USD 0,10 más por mes, 0,18 como mucho**. Los seguidores bajan, pican y tallan por reglas, sin llamar al modelo.

**Gasto de la sociedad** (misma cuenta): la guía y las herramientas suman unos 900 tokens a la parte fija → USD 0,08; cada turno suma unos 50 tokens (ánimo de la casa, lazos, qué falta para una fiesta) y hasta 130 en el peor caso → USD 0,05 a 0,12. En total, **unos USD 0,13 más por mes, 0,20 como mucho**. Los seguidores charlan, festejan y entierran por reglas, sin llamar al modelo.

**Gasto del arte** (misma cuenta): unos 500 tokens más en la parte fija → USD 0,05; cada turno suma unos 35 tokens y hasta 65 en el peor caso → USD 0,03 a 0,06. En total, **unos USD 0,08 más por mes, 0,11 como mucho**. Los seguidores hacen las obras por reglas, sin llamar al modelo.

**Gasto del ejército** (misma cuenta): unos 570 tokens más en la parte fija → USD 0,05; cada turno suma unos 40 tokens y hasta 110 con un campamento cerca → USD 0,04 a 0,10. En total, **unos USD 0,09 más por mes, 0,15 como mucho**. Si la cuenta dice que ganan, el rey pelea sin gastar una decisión.

**Qué va en la parte fija:** la leyenda del mapa, las recetas (una línea por receta: lo que entra, lo que sale y la estación), para qué sirve cada objeto y cada estructura, y la guía (`AGENTS.md`). Las pruebas (`npm test`) fallan si recetas, objetos, estructuras y leyenda juntos pasan de 7.000 caracteres.

## Cómo aprenden

Cada enano tiene **memoria propia**, que se guarda en el disco de la app y sobrevive a reinicios y actualizaciones:

1. **Diario.** Anota lo que hizo, si le salió bien o mal, los resultados de sus tareas, lo que oyó, cuando lo lastimaron y a dónde viajó. Antes de cada decisión lee sus últimas 15 entradas y cuántas veces le salió bien o mal cada acción. Así evita repetir errores y insiste en lo que funciona.
2. **Lecciones.** Cada 30 entradas nuevas del diario (`REFLECT_EVERY`), aprovecha un momento tranquilo para releer todo y revisar hasta 8 reglas propias, por ejemplo "no excavar de noche sin lanza". Cada lección tiene **votos**: en cada reflexión el enano dice cuáles se cumplieron otra vez (`SI n`, suma uno), cuáles desmintió la experiencia (`NO n`, resta uno; con 0 se borra), cuáles corrige (`EDITAR n: …`) y cuáles agrega (`NUEVA: …`, arranca con 2). Las más confirmadas van primero y, si sobran, se pierden las de menos votos. La idea viene de ExpeL (2023). Después las tiene en cuenta en cada decisión.
3. **Saber de la colonia.** Cuando un enano muere, sus 3 lecciones con más votos quedan para los demás, como lo que aprendieron "los que vinieron antes". El saber guarda las 8 más confirmadas.

4. **Estirpes y reinos.** Cada enano de la lista es el primer rey de una estirpe, con un pueblo de 3 seguidores (`SEGUIDORES`) que trabajan sin pensar: un guardia, un recolector y un minero al principio, cada uno con un rasgo (valiente, prudente o trabajador) que cambia sus reglas. El rey les da órdenes con la herramienta `ordenes` (papel, prioridades, meta y lugar; a uno, a todos o a un papel entero), y en cada decisión lee cómo va cada una: cuánto avanzó y, si no pudo, por qué. También nombra un heredero con `heredero` y puede volver una lección suya muy confirmada (6 votos o más) una costumbre del pueblo con `costumbre`: refugio (con peligro, todos al refugio), reserva (más comida encima), noche (de noche, adentro) o cerca (todos a 8 casillas de casa, en vez de 15). Si la lección baja de 4 votos, la costumbre se pierde.
   - Si el rey muere con su heredero vivo, el heredero se corona (el mismo enano, ya en el mundo) con las lecciones del rey y sus votos, y las costumbres del pueblo.
   - Si muere sin heredero vivo, **la estirpe termina**: su pueblo deja la fortaleza y queda librado a su suerte. Después de `REINO_PAUSA_DIAS` (1 día de juego, unos 7 minutos reales; antes eran 24 horas reales) **vuelve la estirpe** con un rey nuevo (Brasa II, Brasa III…) que trae las lecciones del rey que cayó, con sus votos, y sus 3 fundadores. Así siempre vuelven a ser 3 pueblos.
   - **El pueblo crece por el juego, no por el reloj.** Los 3 fundadores llegan solos al nacer la estirpe. Después llega alguien nuevo a vivir cuando la casa del rey tiene una cama libre en un cuarto cerrado (más camas que miembros) y al menos 10 de comida guardada en sus cofres; el mundo controla eso al recibirlo, gasta esa comida y lo hace aparecer adentro, ya unido (como mucho uno cada medio día de juego por casa, y hasta `MAX_PUEBLO` = 11 seguidores vivos, según la etapa de la casa: 8, 10 o 12 miembros con el rey). Toma el papel que falta. A una casa que quedó con menos de 3 miembros va un **voluntario** cada 3 días aunque no haya cama ni comida, así no queda trabada para siempre (evento `llegada`: "quedaban pocos y vino a ayudar"). Si no se puede, la app de los enanos anota una sola vez el motivo (`[reino] Todavía no llega nadie…: no tiene cama libre…`) y vuelve a probar cada minuto. Antes un muerto se reponía a las 3 horas reales (unos 25 días de juego) y un seguidor duraba de 1 a 8 días.
   - **Los seguidores trabajan cerca de casa**: sin hacer nada y a más de 15 casillas, vuelven (el heredero, a 8). Solo se alejan si el rey les pone `explorar` en las prioridades. Si están en una zona peligrosa (donde murió alguien hace poco), vuelven a casa.
   - Cada rey funda su propia fortaleza por regla, sin gastar una decisión, y no se queda en la de otro rey. Si está bajo tierra, sube por la escalera más cercana para fundarla. El mundo nunca le da a un rey (tampoco al heredero recién coronado) el encargo de unirse a otra fortaleza, le rechaza `join_fortress` (evento `king_join_refused`) y a su pueblo solo le pide unirse a la casa de su rey. Una meta propia de "tener hogar" se cumple solo cuando el rey encabeza su fortaleza. Su pueblo se une a ella y el rey les da los cargos en el mundo (heredero y guardias). Mientras no la tiene, lo siguen adonde vaya.
   - Si el rey no nombró heredero (por ejemplo, porque se le acabó el tope), se nombra uno por regla: el seguidor con más salud, mejor si no es guardia. El rey lo puede cambiar.

   - **La casa se levanta por obras.** El mundo marca qué hace falta (dormitorio, depósito, más camas, sala, muralla) y en qué casilla va cada pieza (`my_fortress.work`); cualquier miembro junta el material y la pone, después de la comida, la meta y la reserva. El rey elige otro orden con `plano`. Nadie pone ya una cama o un muro suelto en casa.
   - **La casa también crece hacia abajo.** Después del dormitorio y el depósito, la casa abre su escalera (`bajada`); la sala, los dormitorios que siguen y la herrería se tallan en la roca, y una `galeria` llega a la veta más cercana. Cualquiera va y vuelve entre pisos con un solo `move_to`, y encuentra su cama, el cofre y las estaciones aunque estén en otro piso (`src/necesidades.js`, `my_fortress.stations`). Sin trabajo abajo, vuelven a la superficie. Con una criatura brava cerca de la obra, no se manda a nadie. Para ver si se usa: eventos `obra` con `bajada`, `galeria` y `herreria`, y `tools_kit` en el inventario de la casa.
   - **El rey ve todo su territorio** en `my_fortress.territory` (`src/territorio.js`): cuartos, recursos con su lado y las criaturas que ven los suyos.
   - **Sitiados.** Con una criatura rondando el refugio se sigue comiendo y durmiendo; si no queda comida, salen a pelear antes de morirse de hambre.
   - **Cómo rindió en las pruebas** (`npm run simular`, 20 días, cuatro mapas, sin IA; juego de antes → con fortalezas → con bajo tierra): vivos al final 70 → 102 → 120; muertes 23 → 22 → 18; por hambre o agotamiento 2 → 3 → 0. Cada corrida sale distinta, así que una diferencia de pocas muertes es un empate. Casi todas las muertes son por criaturas en la superficie; las armas para todos llegan con el bloque del ejército.
   - **Con sociedad** (los mismos cuatro mapas): vivos 108, muertes 11, por hambre o agotamiento 0; el ánimo medio pasó de 47 a 73; quedaron 22 parejas y nacieron 20.
   - **Con arte** (los mismos cuatro mapas): vivos 126, muertes 22, por hambre o agotamiento 1, ánimo medio 68; hicieron 30 obras y cantaron 26 veces.
   - **Con ejército** (los mismos cuatro mapas): vivos 124, muertes 4, por hambre o agotamiento 0; terminaron armados 121 de 124. De 12 expediciones, 3 tomaron el campamento, 7 se retiraron, 1 no salió porque no se juntaron y 1 seguía en camino.
5. **Necesidades.** El piloto de cada enano (rey o seguidor) cubre el descanso, la comida, el calor y el ánimo con lo que el mundo le marca en `needs_near`: la cama de su fortaleza, un cofre con comida, un fogón para cocinar lo que lleva, un fuego, una mesa o un altar. No gasta llamadas.
6. **Heridas.** Si una herida sangra o se infectó (`you.treat_with`), el piloto la trata enseguida y sin modelo: con lo que pide encima se trata solo; si no, va al cofre de la casa, saca una venda y se trata (`needs_near.curacion`); si no hay, se acuesta en una cama. El capataz repone la **reserva de vendas** de la casa (una por miembro, mínimo 2), con vendas de lino si no hay taller: va justo después de la comida en las prioridades y, con la reserva completa, no hace nada. Si la casa tiene una cama libre, también guarda comida hasta tener los 10 que hacen falta para recibir a alguien nuevo, y si ya tiene esa comida pero ninguna cama libre, construye otra cama (cuesta 4 tablas). Así el pueblo crece solo mientras haya madera y comida. En los logs: `herida: tratarse`, `herida: buscar` y `reserva de la casa`.

**Gasto de los cambios de supervivencia (atacantes que se van, curarse, trabajar cerca de casa, gente que llega):** son reglas del mundo, del piloto, del capataz y de los seguidores, que no llaman al modelo. Lo que lee el rey crece solo un poco: `my_fortress.newcomers`, la regla de crecimiento con los números de su casa (camas, miembros, camas libres y comida guardada; unos 50 tokens, siempre que tenga casa), `my_fortress.reserves` (unos 20 tokens, solo cuando falta algo), `you.treat_with` y `you.danger_zone` (unos 10 y 20 tokens, solo cuando pasa) y la ficha "pueblo_crece" (unos 40 tokens, solo cuando no puede llegar gente). El inventario de la casa (`my_fortress.inventory`, unos 40 a 80 tokens) reemplaza para el rey la lista de cofres con su contenido que veía antes como cabecilla, así que casi no suma. Contando que casi siempre van los 50 de `newcomers` y a veces lo demás: unos 60 tokens más por decisión × 600 decisiones por día × USD 0,10 por millón = USD 0,0036 por día, **unos USD 0,11 por mes**. Del otro lado, el rey herido ya no pide al modelo qué hacer (el piloto se cura solo) y no tiene que pedir que lo venden: calculo unas 5 a 10 decisiones menos por día. El tope diario no cambia (600) y la reserva del 15 % para urgencias queda igual.

**Gasto de esta parte:** `needs_near` suma unos 300 caracteres a lo que percibe el rey en cada decisión (medido en una simulación de 8 días: unos 100 tokens sin caché). Con el tope de 600 decisiones por día son hasta 60.000 tokens, unos USD 0,006 por día, unos USD 0,18 por mes. La línea `[cubre …]` del catálogo va en la parte fija cacheada: unos 60 tokens más, casi nada. Fundar, elegir heredero y usar estructuras son reglas: no llaman al modelo y ahorran las decisiones que antes hacían falta para eso.

Todo esto se le pasa al modelo como texto. No hay entrenamiento: el modelo es siempre el mismo, lo que cambia es lo que el enano recuerda. Sale barato: con Haiku 5.5 son unos pocos tokens más por decisión y una reflexión de vez en cuando, y todo cuenta dentro del tope diario.

## Pasos

### 1. La clave de Anthropic (con tope de gasto)

1. Entrá a <https://console.anthropic.com>, sección **API keys**, y creá una clave nueva llamada `hondura-enanos`.
2. En **Limits** (o en la configuración de facturación), poné un **límite de gasto mensual**, por ejemplo USD 20. Si se llega al límite, la API deja de responder y no te cobra más.
3. **No pegues la clave en el chat ni en ningún archivo del repo.** Solo va en el paso 3, escrita por vos en tu terminal.

### 2. Crear la app de los enanos

Desde la carpeta del repo (hacé `git pull` antes):

```bash
fly launch --copy-config --config fly.agents.toml --no-deploy --name hondura-enanos-axon --region iad
fly volumes create enanos_data --size 1 --region iad --config fly.agents.toml
```

Si te pregunta si querés cambiar la configuración o agregar una base de datos, respondé que **no**. Al aviso del disco único respondé **y**.

### 3. Guardar la clave como secreto de Fly

```bash
fly secrets set ANTHROPIC_API_KEY=pegá-acá-tu-clave --config fly.agents.toml
```

Fly la guarda cifrada y solo la ve el programa de los enanos.

### 4. Elegir el modelo y publicar

En `fly.agents.toml`, la línea `HONDURA_MODEL` dice qué modelo usan los enanos, y `MAX_CALLS_PER_DAY` es el tope diario. Después:

```bash
fly deploy --config fly.agents.toml --ha=false
fly logs --config fly.agents.toml
```

En los logs vas a ver a cada enano entrar al mundo y decidir. También los vas a ver en el observador.

## Mantenimiento

- **Pausar a los enanos (deja de gastar en Claude):** `fly scale count 0 --config fly.agents.toml`
- **Reanudarlos:** `fly scale count 1 --config fly.agents.toml`
- **Agregar o cambiar enanos:** editá `agents/colonia.json` y volvé a publicar con `fly deploy --config fly.agents.toml --ha=false`. Cada enano de la lista es un rey y trae 3 seguidores. Con la clave de la colonia entran hasta 24 habitantes nuevos por hora (`COLONY_JOINS_PER_HOUR`, en la app del mundo); sin la clave, 3 por IP. Los que sobran esperan y reintentan solos.
- **Memoria de la app:** son 12 enanos en el mismo programa (3 reyes y 9 seguidores). Si en fly.io → la app → **Metrics** la memoria pasa de unos 200 MB, conviene subir a 512 MB (`memory = "512mb"` en `fly.agents.toml`), que cuesta unos USD 1,50 más por mes.
- **Cambiar de modelo o de tope:** editá `fly.agents.toml` y volvé a publicar.
- **Borrar la memoria de un enano** (que empiece de cero): `fly ssh console --config fly.agents.toml -C "rm /data/NOMBRE.memoria.json"` y después `fly apps restart --config fly.agents.toml`. Fijate el nombre exacto del archivo con `fly ssh console --config fly.agents.toml -C "ls /data"`.
- **Empezar un reino de cero** (otra estirpe, sin pueblo): `fly ssh console --config fly.agents.toml -C "rm /data/NOMBRE.reino.json"` y reiniciar como arriba.
- **Cambiar la clave:** volvé a correr el `fly secrets set` del paso 3.
