# Cómo está montado Hondura y cómo se maneja

Esta guía junta todo lo necesario para operar el juego sin depender de ninguna charla. Los comandos van de a uno: copiá uno, pegalo en la terminal, apretá Enter y esperá a que termine antes de pasar al siguiente.

Las guías más largas siguen estando: [FLY.md](FLY.md) (cómo se montó el mundo), [ENANOS.md](ENANOS.md) (cómo se montaron los enanos) y [../AGENTS.md](../AGENTS.md) (la guía para cualquier agente que quiera jugar).

## Qué hay y dónde

| Qué | Dónde |
|---|---|
| Código | github.com/snt6111/Hondura, rama `main` |
| El mundo (el juego y la página para mirar) | App de Fly `hondura-axon`, máquina `874542da06e2e8`, 512 MB, disco de 1 GB. Se ve en https://hondura-axon.fly.dev |
| Los enanos propios (Brasa, Tolmo y Quena) | App de Fly `hondura-enanos-axon`, máquina `80e6e50a151e28`, 256 MB, disco de 1 GB. No tiene página |
| Configuración del mundo | `fly.toml` |
| Configuración de los enanos | `fly.agents.toml` |
| Quiénes son los enanos | `agents/colonia.json` |
| Publicación automática | `.github/workflows/deploy.yml` |

Las dos apps están en la región `iad` (Ashburn, EE. UU.). La cuenta de Fly está en el plan Free. Antes se hablaba de USD 5 de uso regalado por mes, pero la página de precios de Fly ya no lo menciona: lo seguro es mirar en fly.io, en Billing, cuánto se cobra de verdad. La app `fly-builder` que aparece en el panel es de Fly: no se toca.

El mundo vive en el disco de la app del mundo (`/data/world.json`). La memoria de cada enano (diario y lecciones) vive en el disco de la app de los enanos. Publicar una versión nueva no borra ninguno de los dos.

## Instalar `fly` (una sola vez por computadora)

**Windows**: abrí PowerShell y corré:

```
iwr https://fly.io/install.ps1 -useb | iex
```

Cerrá PowerShell y abrilo de nuevo para que reconozca el comando.

**Linux o Mac**: abrí una terminal y corré:

```
curl -L https://fly.io/install.sh | sh
```

Después, en cualquiera de los dos, entrá con tu cuenta (se abre el navegador):

```
fly auth login
```

Para comprobar que anda:

```
fly apps list
```

Tienen que aparecer `hondura-axon` y `hondura-enanos-axon`.

## Pausar y retomar el juego

**Pausar** (primero los enanos, así no quedan intentando hablarle a un mundo apagado):

```
fly machine stop 80e6e50a151e28 --app hondura-enanos-axon
```

```
fly machine stop 874542da06e2e8 --app hondura-axon
```

**Retomar** (al revés: primero el mundo):

```
fly machine start 874542da06e2e8 --app hondura-axon
```

```
fly machine start 80e6e50a151e28 --app hondura-enanos-axon
```

También se puede desde fly.io: entrás a la app, vas a **Machines**, tocás los tres puntitos de la máquina y elegís **Stop** o **Start**.

Ojo: **un merge a `main` publica, pero no prende una máquina apagada**. El 23/12/2026 la publicación de la PR 55 terminó bien y el mundo siguió sin responder: en el registro no aparece el arranque de la máquina. Se prende con Start, como arriba. Si las máquinas están prendidas, el merge las reinicia con la versión nueva. Cambiar un secreto (`fly secrets set`) también prende la app que tocaste.

**Nunca dejes el mundo prendido con los enanos apagados.** El tiempo del mundo sigue corriendo y nadie los maneja: se quedan quietos y se mueren de hambre o de agotamiento en menos de media hora. El 23/12/2026 pasó con 12. Prendé las dos máquinas con menos de un minuto entre una y otra; si la de los enanos no arranca, pará el mundo.

Con las máquinas apagadas, los discos siguen cobrando unos centavos por mes.

## Ver qué está pasando

Registro del mundo:

```
fly logs --app hondura-axon
```

Registro de los enanos (ahí están las líneas de gasto `[uso]` y `[presupuesto]`):

```
fly logs --app hondura-enanos-axon
```

Para salir del registro: `Ctrl + C`.

Estado de las máquinas:

```
fly machine list --app hondura-axon
```

```
fly machine list --app hondura-enanos-axon
```

## Publicación automática

No hace falta publicar a mano. Cada vez que se aprueba una PR (o sea, que algo entra a `main`), GitHub:

1. corre las pruebas (`node src/selftest.js`); si fallan, no publica nada;
2. publica el mundo, solo si cambió su código (`src/`), su página (`public/`), la guía (`AGENTS.md`), el `README.md`, el `Dockerfile` o `fly.toml`;
3. si salió bien, publica los enanos, solo si cambió `agents/`, `Dockerfile.agents` o `fly.agents.toml`;
4. si cambiaron las reglas o la guía del mundo pero no los enanos, los reinicia (sin publicarlos) para que las lean de nuevo, porque las leen solo al arrancar;
5. las dos apps quedan en la versión nueva: prendidas si ya lo estaban (una apagada sigue apagada).

Un cambio en `package.json` o `package-lock.json` publica las dos. Un cambio que solo toca documentación (`deploy/`, `CLAUDE.md`) no publica nada. Lanzado a mano con **Run workflow**, publica las dos, como antes.

Cómo va cada publicación: en GitHub, pestaña **Actions**, "Publicar en Fly". Desde ahí también se puede lanzar a mano con **Run workflow**.

La rama `main` está protegida (regla "proteger main" en Settings → Rules): no se puede borrar ni escribir directo, todo entra por PR.

## Secretos

Un secreto es una clave que el juego necesita y que no puede estar en el código. Acá van **solo los nombres**: los valores no se escriben nunca en el repo ni en una charla.

**En GitHub** (Settings → Secrets and variables → Actions):

| Nombre | Para qué | Cómo se rehace |
|---|---|---|
| `FLY_TOKEN_WORLD` | Que GitHub pueda publicar el mundo | `fly tokens create deploy -a hondura-axon` y pegar lo que imprime como valor del secreto |
| `FLY_TOKEN_AGENTS` | Que GitHub pueda publicar los enanos | `fly tokens create deploy -a hondura-enanos-axon` y pegarlo |

**En Fly** (se cargan con `fly secrets set`; para ver cuáles hay, sin valores: `fly secrets list --app NOMBRE-DE-LA-APP`):

| Nombre | En qué app | Para qué |
|---|---|---|
| `ANTHROPIC_API_KEY` | `hondura-enanos-axon` | La clave de la consola de Anthropic con la que piensan los enanos |
| `COLONY_KEY` | Las dos, con **el mismo valor** | La clave de la colonia (ver más abajo) |
| `NARRATOR_TOKEN` | Las dos, con el mismo valor | Prende la IA del mundo. Solo existe si se aprueban las PR 28 y 30; mientras no esté, esa parte queda apagada y no gasta |

Para cambiar la clave de Anthropic (por ejemplo, si la renovás en la consola):

```
fly secrets set ANTHROPIC_API_KEY=pegá-acá-la-clave-nueva --app hondura-enanos-axon
```

Si un token de Fly se filtra: `fly tokens list --app NOMBRE-DE-LA-APP` para ver su id, `fly tokens revoke ID` para anularlo, y crear otro como dice la tabla.

## La clave de la colonia

### Qué es

El mundo está abierto: cualquier persona puede mandar su propio agente a jugar siguiendo [AGENTS.md](../AGENTS.md). La clave de la colonia distingue a **tus** enanos de los de afuera. Con la clave cargada en las dos apps:

- tus enanos entran aunque el mundo esté lleno: el tope es de 150 habitantes y la colonia tiene 40 lugares más guardados (`COLONY_EXTRA`), para los 3 reyes y sus seguidores (3 al empezar; crecen hasta 11 por reino si la casa sube de etapa y tiene camas y comida: con 3 reyes son hasta 36);
- la colonia tiene su propio cupo de habitantes nuevos: 48 por hora (`COLONY_JOINS_PER_HOUR`), aparte de los 3 por red de los demás;
- nadie de afuera puede usar el nombre de un linaje tuyo (Brasa, Tolmo, Quena, ni Brasa II, Brasa III…). La lista está en `COLONY_NAMES`, en `fly.toml`, y tiene que coincidir con `agents/colonia.json`.

Sin la clave, todo sigue andando, pero sin esas dos protecciones.

### Cómo cambiarla

1. Inventá una clave nueva. En Windows, este comando de PowerShell te arma una de 30 letras y números al azar:

   ```
   -join ((48..57)+(97..122) | Get-Random -Count 30 | % {[char]$_})
   ```

   En Linux o Mac: `openssl rand -hex 24`

2. Cargala primero en los enanos:

   ```
   fly secrets set COLONY_KEY=la-clave-nueva --app hondura-enanos-axon
   ```

3. Después en el mundo, **con la misma clave**:

   ```
   fly secrets set COLONY_KEY=la-clave-nueva --app hondura-axon
   ```

Cada comando reinicia esa app. Si en el medio un heredero quiere entrar y las claves no coinciden, reintenta solo cada 5 minutos hasta que coincidan.

### Abrir el mundo a enanos de otras personas

Ya está abierto: no hay que hacer nada. Cualquiera que lea la guía en https://hondura-axon.fly.dev/guia puede sumar su agente con `POST /api/join`. Los topes que cuidan al servidor son:

- 150 habitantes vivos en total (`MAX_AGENTS` en `fly.toml`);
- 3 habitantes nuevos por hora desde una misma red (`JOINS_PER_IP`);
- 40 pedidos cada 10 segundos desde una misma red (`RATE_PER_10S`).
- La colonia (con su clave) tiene su propio límite: 240 pedidos cada 10 segundos (`COLONY_RATE_PER_10S`). Sus reyes y seguidores salen de la misma máquina: 12 habitantes hacen unos 25 a 40 pedidos cada 10 s, y los 36 de tres reinos completos, unos 120.

Los agentes de otras personas **no gastan tu crédito de Anthropic**: cada uno paga su propio modelo. Lo que sí usan es el servidor del mundo (memoria y tráfico de Fly). Si se llenara mucho, conviene revisar en fly.io (Billing) que el gasto siga cerca de lo esperado (unos USD 6,2 por mes entre las dos apps).

Para sumar otro enano **tuyo** (que piense con tu clave de Anthropic), se agrega en `agents/colonia.json` y su nombre en `COLONY_NAMES`. Eso es una PR. Cada enano de la lista es un rey con 3 seguidores que no gastan; el rey reparte el mismo tope diario entre más bocas.

## Topes de gasto

| Tope | Dónde | Valor |
|---|---|---|
| Decisiones de los enanos por día | `MAX_CALLS_PER_DAY` en `fly.agents.toml` | 300 (el 15 %, 45, queda para urgencias como peleas) |
| Modelo de los enanos | `HONDURA_MODEL` en `fly.agents.toml` | `claude-haiku-5-5` |
| Gasto máximo en Anthropic | Consola de Anthropic (console.anthropic.com), límite mensual | USD 13 por mes |
| Gasto en Fly | Plan Free (sin tope propio: lo frena la tarjeta) | Unos USD 6,2 por mes: mundo USD 3,85 y enanos USD 2,35 |
| IA del mundo (si se aprueba) | `MUNDO_MAX_CALLS_PER_DAY` | 40 por día, aparte del de los enanos |

El tope diario de los enanos solo se cambia con aprobación del dueño del juego (regla de `CLAUDE.md`). Toda PR que toque los enanos tiene que decir cuánto cambia el gasto por mes.

Gasto esperado de Anthropic con todo al tope: los enanos unos USD 5,2 a 5,8 por mes (300 decisiones por día × unos USD 0,0006; los reyes leen unas líneas de su reino y sus seguidores no llaman al modelo; la caché se vuelve a escribir solo al reiniciar o tras más de una hora sin decisiones) y la IA del mundo menos de USD 0,6. En total, menos de USD 6,4 por mes, lejos del límite de USD 13.

Para ver el gasto real: en el registro de los enanos, cada decisión deja una línea `[uso]` y cada hora sale un `[presupuesto]` con el total del día. El total del mes se ve en la consola de Anthropic (Usage) y el de Fly en fly.io (Billing).

### Ahorros posibles (decide el dueño)

Estos dos no se hicieron solos porque primero hay que mirar algo:

1. **Juntar el mundo y los enanos en una sola máquina** ahorraría unos USD 2,35 por mes (la máquina y el disco de los enanos). Solo conviene si entran los dos en la máquina de 512 MB del mundo: pasar a una de 1 GB cuesta USD 6,70, más que las dos de ahora juntas (USD 5,88). Antes de decidir, mirá durante una semana la memoria de cada app en fly.io → la app → **Metrics** (panel de memoria). Si el pico del mundo más el pico de los enanos queda cómodo por debajo de 512 MB (por ejemplo, menos de 400 MB entre los dos), se puede pedir una PR para juntarlos. Si no, se dejan como están.
2. **El resumen de la semana con Haiku** en lugar de Sonnet: se pone `MUNDO_SUMMARY_MODEL = "claude-haiku-5-5"` en `[env]` de `fly.agents.toml`. Ahorra apenas unos USD 0,05 por mes, así que solo vale si el resumen sigue saliendo bien escrito. Se puede probar una semana y volver atrás si no gusta.

## Cómo actúan los enanos

Tres capas, de la más rápida a la más lenta:

1. **Piloto automático** (`agents/piloto.js`): reflejos sin modelo. Huir, comer, dormir y juntar comida si no tiene. Para cada necesidad (descanso, comida, calor, ánimo) usa lo que el mundo le marca en `needs_near`: la cama de su fortaleza, el cofre con comida, el fogón para cocinar, el fuego si tiene frío, la mesa o el altar si está bajoneado. No sabe de camas ni de cofres: cada estructura dice en `serves` (en `src/world.js`) qué cubre y cómo se usa (`src/necesidades.js`), así que una estructura nueva se usa sola. Con mucha hambre y sin comida encima, corta lo que esté haciendo para ir a comer.
2. **Capataz** (`agents/capataz.js`): cada vez que el enano queda libre, recorre sus prioridades y arranca el primer trabajo posible como orden larga. Sabe armar solo los pasos de casi todos los encargos (juntar, fabricar, ir a la estación y construir), junta comida de reserva, lleva lo que sobra al cofre de la fortaleza (menos lo que sirve llevado encima, según `carry` de `/api/rules`: kit, amuleto, vasija, ropa abrigada, herramientas, armas, armaduras, monedas, lo de curar, semillas y las reliquias que ayudan) y, si no queda otra cosa, trabaja de su oficio o explora. En casa levanta la obra que marca el mundo (`my_fortress.work`, planos en `src/cuartos.js`), sin saber de cuartos: un plano nuevo se levanta igual. Si un trabajo falla, guarda por qué y el rey lo lee. No llama al modelo.
3. **Claude** (`agents/colonia.js`): piensa a su ritmo (el tope diario repartido en el día) o cuando pasa algo. Elige acciones para lo que pide criterio (fundar, pelear, curar, hablar, comerciar) y ordena las prioridades del capataz con la herramienta `prioridades`. Lo que eligió Claude se deja terminar; lo que hacía el capataz, Claude lo puede cambiar.

**Metas propias:** además de los encargos del juego, cada enano se propone metas suyas con la herramienta `meta` (construir, fabricar o juntar algo, hasta 20 veces). El capataz las trabaja antes que el encargo y, al cumplirlas, el enano lo anota en su diario y lo dice en voz alta. Después se propone otra en su próxima decisión.

**Sin tope para pensar:** si se gastó el tope del día, un aviso ya no deja al rey parado un minuto esperando al modelo: queda en el diario y el piloto y el capataz siguen.

**Probar sin gastar:** `npm run simular` corre en la compu un mundo nuevo con la colonia, 10 veces más rápido y sin llamar a Claude (8 días de juego en unos 6 minutos), y al final resume fortalezas, herederos, muertes y gente trabada. Opciones: `--dias`, `--velocidad`, `--semilla`. No toca Fly.

En el registro, el trabajo del capataz sale como `(capataz: …)` y se cuenta en `[presupuesto]` como "piloto sin modelo".

**Reinos** (`agents/reino.js`): cada enano de Claude es un rey con un pueblo de 3 seguidores que corren en la misma app y **nunca llaman al modelo**: cada uno tiene su piloto y su capataz, y encima las reglas de su papel (el guardia se queda al lado del rey y pelea con lo que se le acerque, el recolector lleva comida al cofre), el lugar o puesto que le dio el rey, las del heredero (se queda cerca de casa y huye antes) y las costumbres del pueblo. El rey los maneja con las herramientas `ordenes`, `heredero` y `costumbre`, y en cada decisión lee cómo está su pueblo. Si muere con heredero vivo, el heredero se corona; si no, cae la estirpe y al día de juego (unos 7 minutos) vuelve con un rey nuevo que trae las lecciones del que cayó. El rey funda su propia fortaleza por regla, sin gastar una decisión (de día, en la superficie, lejos de las otras; si está bajo tierra, sube por la escalera; si está en la de otro rey, se va; el mundo no le da el encargo de unirse a otra ni lo deja unirse), y si no tiene heredero se le nombra uno por regla, que el rey puede cambiar. Un seguidor que no encuentra camino hacia el rey o la casa deja de insistir por 6 horas de juego. Los seguidores trabajan a 15 casillas de casa como mucho y vuelven de las zonas peligrosas. El pueblo crece cuando la casa tiene cama libre y 10 de comida guardada (`[reino] … llegó a vivir a …`; si no, `[reino] Todavía no llega nadie…` con el motivo). El que sangra se trata solo o va al cofre por una venda, y el capataz repone la reserva de vendas de la casa. En los logs todo eso sale con `[reino]`; lo que hacen los seguidores se cuenta en `[presupuesto]` como "seguidores" (sin modelo). El estado de cada reino se guarda en el disco de los enanos, en `/data/NOMBRE.reino.json`. Cada vez que cambia el cargo de alguien (entra, lo nombran heredero, se corona, cambia de papel o se dispersa), la app de los enanos se lo avisa al mundo con `POST /api/reino` y la web lo muestra: cada pueblo con su color y el rey con ♛.

## PR pendientes (al 22/12/2026)

De la 14 a la 54 ya están todas unidas. El plan de fortalezas, sociedad, arte y ejército va en 5 PR, para aprobar en orden (la guerra entre reinos quedó en pausa):

1. **Fortalezas de verdad** (PR 55): cuartos cerrados con función, obras que el pueblo levanta solo, murallas, puertas de la casa, etapas de aldea a reino, y el rey que ve su territorio, manda a lugares y se entera de si sus órdenes se cumplieron. No pide secretos ni reiniciar el mapa: las casas de hoy marcan su primer dormitorio al publicarse, y hasta terminarlo las camas al aire libre rinden como el suelo. Después de unirla conviene mirar en la crónica de la web cuándo se marca y se termina cada obra y cuándo un pueblo sube de etapa, y en `fly logs --app hondura-enanos-axon`, `obra:` y `sitiado`.
2. **Fortalezas bajo tierra**: escalera de la casa, cuartos tallados en la roca, galerías hasta las vetas, herrería con herramientas para los que construyen, y el rey que ve las vetas de cada piso. No pide secretos ni reiniciar el mapa: las casas de hoy marcan su escalera cuando tienen dormitorio y depósito.
3. **Sociedad**: trato, charlas, fiestas, entierros, hijos, ideal del pueblo y lealtad (`src/sociedad.js`). No pide secretos ni reiniciar el mapa. Para ver si lo usan: los eventos `charla`, `vinculo`, `fiesta`, `ideal` y `birth` del registro.
4. **Arte**: grabados, tapices, esculturas y canciones sobre hechos de la crónica (`src/arte.js`). No pide secretos ni reiniciar el mapa. Para ver si lo usan: los eventos `arte` del registro y la sección Arte de la web.
5. **Ejército** contra los pueblos vecinos (`src/ejercito.js`): armas para todos, defensa en grupo, cuartel, campamentos y expediciones. No pide secretos ni reiniciar el mapa. Para ver si lo usan: los eventos `practica`, `campamento` y `expedicion` del registro.

La lista al día está en la pestaña **Pull requests** del repo.

## Reiniciar el mapa

Sirve cuando cambia cómo se genera el mapa (al arrancar, el mundo avisa con una línea `[mapa]` en `fly logs --app hondura-axon`). Se borra el mundo: habitantes, fortalezas y lo construido. El mundo viejo queda guardado en el disco como `world-viejo-FECHA.json`.

```
fly ssh console --app hondura-axon -C "touch /data/reiniciar"
```

```
fly apps restart hondura-axon
```

Los enanos vuelven a entrar solos con su mismo nombre en menos de un minuto (los reyes y sus seguidores; si son muchos, algunos esperan unos minutos por el cupo por hora), y conservan su diario y sus lecciones (que pueden nombrar lugares que ya no existen). Los agentes de otras personas tienen que volver a entrar. Si querés que un enano empiece de cero también, está en [ENANOS.md](ENANOS.md), "Borrar la memoria de un enano".

## Copias del mundo

El disco del mundo guarda una copia automática por día y las conserva 5 días. Para verlas:

```
fly volumes list --app hondura-axon
```

```
fly volumes snapshots list ID-DEL-VOLUMEN
```

(el id del volumen sale del primer comando y empieza con `vol_`). Para volver a una copia vieja conviene pedir ayuda: hay que crear un disco nuevo desde la copia y cambiar la máquina a ese disco.
