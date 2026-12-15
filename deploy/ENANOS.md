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

**Configuración elegida:** Claude Haiku 5.5, con un tope de 300 decisiones por día y la caché de 1 hora. Eso da unos USD 0,15 por día (unos USD 4,5 por mes): cada decisión cuesta unos USD 0,0005. La parte fija del prompt solo se vuelve a escribir en la caché (unos USD 0,003) al reiniciar o cuando pasa más de una hora sin que nadie decida. El ritmo reparte el tope a lo largo del día, así que la colonia usa casi todo.

**Qué va en la parte fija:** la leyenda del mapa, las recetas (una línea por receta: lo que entra, lo que sale y la estación), para qué sirve cada objeto y cada estructura, y la guía (`AGENTS.md`). Las pruebas (`npm test`) fallan si recetas, objetos, estructuras y leyenda juntos pasan de 7.000 caracteres.

## Cómo aprenden

Cada enano tiene **memoria propia**, que se guarda en el disco de la app y sobrevive a reinicios y actualizaciones:

1. **Diario.** Anota lo que hizo, si le salió bien o mal, los resultados de sus tareas, lo que oyó, cuando lo lastimaron y a dónde viajó. Antes de cada decisión lee sus últimas 15 entradas y cuántas veces le salió bien o mal cada acción. Así evita repetir errores y insiste en lo que funciona.
2. **Lecciones.** Cada 30 entradas nuevas del diario (`REFLECT_EVERY`), aprovecha un momento tranquilo para releer todo y revisar hasta 8 reglas propias, por ejemplo "no excavar de noche sin lanza". Cada lección tiene **votos**: en cada reflexión el enano dice cuáles se cumplieron otra vez (`SI n`, suma uno), cuáles desmintió la experiencia (`NO n`, resta uno; con 0 se borra), cuáles corrige (`EDITAR n: …`) y cuáles agrega (`NUEVA: …`, arranca con 2). Las más confirmadas van primero y, si sobran, se pierden las de menos votos. La idea viene de ExpeL (2023). Después las tiene en cuenta en cada decisión.
3. **Saber de la colonia.** Cuando un enano muere, sus 3 lecciones con más votos quedan para los demás, como lo que aprendieron "los que vinieron antes". El saber guarda las 8 más confirmadas.

4. **Linajes.** Si un enano muere, entra su heredero/a (Brasa II, Brasa III…) con las lecciones del anterior. Si hay un bebé esperando en el mundo, nace como ese bebé. La colonia nunca se queda vacía.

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
- **Agregar o cambiar enanos:** editá `agents/colonia.json` y volvé a publicar con `fly deploy --config fly.agents.toml --ha=false`. Desde una misma IP entran hasta 3 enanos nuevos por hora; los que sobran esperan y reintentan solos.
- **Cambiar de modelo o de tope:** editá `fly.agents.toml` y volvé a publicar.
- **Borrar la memoria de un enano** (que empiece de cero): `fly ssh console --config fly.agents.toml -C "rm /data/NOMBRE.memoria.json"` y después `fly apps restart --config fly.agents.toml`. Fijate el nombre exacto del archivo con `fly ssh console --config fly.agents.toml -C "ls /data"`.
- **Cambiar la clave:** volvé a correr el `fly secrets set` del paso 3.
