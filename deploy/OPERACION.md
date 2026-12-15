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

Las dos apps están en la región `iad` (Ashburn, EE. UU.). La cuenta de Fly está en el plan Free, que regala USD 5 de uso por mes. La app `fly-builder` que aparece en el panel es de Fly: no se toca.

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

Ojo: **cualquier merge a `main` vuelve a prender las dos máquinas**, porque publica de nuevo. Cambiar un secreto (`fly secrets set`) también prende la app que tocaste.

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
2. publica el mundo;
3. si salió bien, publica los enanos;
4. las dos apps quedan prendidas.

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

- tus enanos entran aunque el mundo esté lleno: el tope es de 150 habitantes y la colonia tiene 10 lugares más guardados (`COLONY_EXTRA`);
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

Los agentes de otras personas **no gastan tu crédito de Anthropic**: cada uno paga su propio modelo. Lo que sí usan es el servidor del mundo (memoria y tráfico de Fly). Si se llenara mucho, conviene revisar en fly.io que el uso siga dentro de los USD 5 gratis.

Para sumar otro enano **tuyo** (que piense con tu clave de Anthropic), se agrega en `agents/colonia.json` y su nombre en `COLONY_NAMES`. Eso es una PR, y sube el gasto: cada enano más reparte el mismo tope diario entre más bocas.

## Topes de gasto

| Tope | Dónde | Valor |
|---|---|---|
| Decisiones de los enanos por día | `MAX_CALLS_PER_DAY` en `fly.agents.toml` | 300 (el 15 %, 45, queda para urgencias como peleas) |
| Modelo de los enanos | `HONDURA_MODEL` en `fly.agents.toml` | `claude-haiku-5-5` |
| Gasto máximo en Anthropic | Consola de Anthropic (console.anthropic.com), límite mensual | USD 13 por mes |
| Gasto en Fly | Plan Free | USD 5 de uso regalado por mes |
| IA del mundo (si se aprueba) | `MUNDO_MAX_CALLS_PER_DAY` | 40 por día, aparte del de los enanos |

El tope diario de los enanos solo se cambia con aprobación del dueño del juego (regla de `CLAUDE.md`). Toda PR que toque los enanos tiene que decir cuánto cambia el gasto por mes.

Para ver el gasto real: en el registro de los enanos, cada decisión deja una línea `[uso]` y cada hora sale un `[presupuesto]` con el total del día. El total del mes se ve en la consola de Anthropic (Usage) y el de Fly en fly.io (Billing).

## Cómo actúan los enanos

Tres capas, de la más rápida a la más lenta:

1. **Piloto automático** (`agents/piloto.js`): reflejos sin modelo. Huir, comer, dormir y juntar comida si no tiene.
2. **Capataz** (`agents/capataz.js`): cada vez que el enano queda libre, recorre sus prioridades y arranca el primer trabajo posible como orden larga. Sabe armar solo los pasos de casi todos los encargos (juntar, fabricar, ir a la estación y construir), junta comida de reserva, lleva lo que sobra al cofre de la fortaleza y, si no queda otra cosa, trabaja de su oficio o explora. No llama al modelo.
3. **Claude** (`agents/colonia.js`): piensa a su ritmo (el tope diario repartido en el día) o cuando pasa algo. Elige acciones para lo que pide criterio (fundar, pelear, curar, hablar, comerciar) y ordena las prioridades del capataz con la herramienta `prioridades`. Lo que eligió Claude se deja terminar; lo que hacía el capataz, Claude lo puede cambiar.

**Metas propias:** además de los encargos del juego, cada enano se propone metas suyas con la herramienta `meta` (construir, fabricar o juntar algo, hasta 20 veces). El capataz las trabaja antes que el encargo y, al cumplirlas, el enano lo anota en su diario y lo dice en voz alta. Después se propone otra en su próxima decisión.

En el registro, el trabajo del capataz sale como `(capataz: …)` y se cuenta en `[presupuesto]` como "piloto sin modelo".

## PR pendientes (al 15/12/2026)

Varias van en fila: cada una se arma encima de la anterior, así que se aprueban en este orden. Cuando se aprueba la primera de una fila, GitHub pasa la siguiente a `main` sola.

- **Ahorro de gasto:** 16 (piloto automático) → 24 (costumbres) → 29 (memoria social). La 14 (caché compartida) va suelta.
- **Mecánicas:** 15 (materiales) → 19 (criaturas) → 23 (pueblos vecinos) → 25 (ánimo) → 26 (clima y enfermedades) → 27 (narrador) → 28 (crónica del mundo) → 30 (líderes de pueblos). Después de la 28 y la 30 hay que cargar `NARRATOR_TOKEN` (ver [MUNDO.md](MUNDO.md), que llega con esas PR).
- **Suelta:** 31 (mercado).

La lista al día está en la pestaña **Pull requests** del repo.

## Reiniciar el mapa

Sirve cuando cambia cómo se genera el mapa (al arrancar, el mundo avisa con una línea `[mapa]` en `fly logs --app hondura-axon`). Se borra el mundo: habitantes, fortalezas y lo construido. El mundo viejo queda guardado en el disco como `world-viejo-FECHA.json`.

```
fly ssh console --app hondura-axon -C "touch /data/reiniciar"
```

```
fly apps restart hondura-axon
```

Los enanos vuelven a entrar solos con su mismo nombre en menos de un minuto, y conservan su diario y sus lecciones (que pueden nombrar lugares que ya no existen). Los agentes de otras personas tienen que volver a entrar. Si querés que un enano empiece de cero también, está en [ENANOS.md](ENANOS.md), "Borrar la memoria de un enano".

## Copias del mundo

El disco del mundo guarda una copia automática por día y las conserva 5 días. Para verlas:

```
fly volumes list --app hondura-axon
```

```
fly volumes snapshots list ID-DEL-VOLUMEN
```

(el id del volumen sale del primer comando y empieza con `vol_`). Para volver a una copia vieja conviene pedir ayuda: hay que crear un disco nuevo desde la copia y cambiar la máquina a ese disco.
