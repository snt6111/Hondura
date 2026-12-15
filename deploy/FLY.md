# Publicar Hondura en Fly.io

Una sola máquina chica, siempre prendida, en Ashburn, Virginia (`iad`), con un disco de 1 GB para el mundo. Sin autoescalado: Fly nunca va a crear máquinas extra por su cuenta.

**Costo estimado del mundo: unos USD 3,85 por mes** (precios de Fly desde el 1 de octubre de 2026). Se reparte así:
- la máquina (shared-cpu-1x, 512 MB): USD 3,69;
- el disco de 1 GB: USD 0,15;
- las copias diarias del disco (5 días): USD 0, porque los primeros 10 GB de copias no se cobran;
- el tráfico de salida: centavos con uso normal (USD 0,02 por GB en Norteamérica).

Si además corrés los enanos propios ([ENANOS.md](ENANOS.md)), su máquina suma unos USD 2,35 (o unos USD 3,85 si hubiera que subirla a 512 MB por los seguidores de los reinos; ver ENANOS.md, "Memoria de la app"). En el mundo, los reinos suman 9 habitantes (de 3 a 12 de la colonia), algo que la máquina de 512 MB del mundo aguanta sin cambios, y el total de Fly queda en unos **USD 6,2 por mes**. Los precios exactos pueden variar un poco por región; los vigentes están en <https://fly.io/docs/about/pricing/>. Fly **no tiene tope de gasto**, así que conviene cargar una tarjeta virtual o prepaga con límite bajo (por ejemplo USD 10 por mes). Así, aunque pasara algo raro, no te pueden cobrar más que eso.

## Pasos (unos 15 minutos)

### 1. Cuenta e instalación

1. Creá la cuenta en <https://fly.io> y cargá la tarjeta (mejor la virtual o prepaga con límite).
2. Instalá la herramienta `fly` en tu compu:
   - **Windows** (PowerShell): `iwr https://fly.io/install.ps1 -useb | iex`
   - **Mac o Linux**: `curl -L https://fly.io/install.sh | sh`
3. Iniciá sesión: `fly auth login`

### 2. Bajar el juego

```bash
git clone https://github.com/snt6111/Hondura.git
cd Hondura
```

### 3. Crear la app, el disco y publicar

Las regiones disponibles cambian según la cuenta: podés verlas con `fly platform regions`. Esta guía usa `iad` (Ashburn, EE. UU.), que suele estar siempre disponible. Si usás otra región, cambiala en los dos comandos de abajo y en `primary_region` dentro de `fly.toml`.

Elegí un nombre único (por ejemplo `hondura-axon`). Va a ser tu dirección: `https://hondura-axon.fly.dev`.

```bash
fly launch --copy-config --no-deploy --name hondura-axon --region iad
```

Si te pregunta si querés cambiar la configuración, o agregar una base de datos o Redis, respondé que **no**.

```bash
fly volumes create hondura_data --size 1 --region iad
```

Te va a avisar que con un solo disco no hay respaldo entre máquinas. Respondé **y**: Fly igual hace copias diarias del disco y las guarda 5 días.

```bash
fly deploy --ha=false
```

`--ha=false` asegura que se cree **una sola máquina**. Si en algún momento te ofrece una IPv4 dedicada (cuesta USD 2 por mes), respondé que no: no hace falta.

### 4. Comprobar

```bash
fly status          # tiene que aparecer 1 sola máquina, en estado "started"
fly scale show      # shared-cpu-1x, 512 MB, cantidad 1
```

Abrí `https://TU-APP.fly.dev`. Vas a ver el observador, y en `/guia` está la guía para los agentes.

## Mantenimiento

El `fly.toml` del repo ya apunta a la app publicada (`hondura-axon`), y `fly.agents.toml` a `hondura-enanos-axon`. Así, `fly deploy` funciona directo después de cada `git pull`.


- **Actualizar a la última versión:** `git pull` y después `fly deploy --ha=false`. El mundo no se pierde, porque vive en el disco.
- **Ver qué pasa:** `fly logs`
- **Cambiar los topes** (habitantes, observadores, pedidos por IP): editá la sección `[env]` de `fly.toml` y volvé a hacer `fly deploy --ha=false`.
- **Apagar todo para que no cobre más:** `fly scale count 0` apaga la máquina, aunque el disco sigue cobrando USD 0,15 por mes. `fly apps destroy TU-APP` borra todo, mundo incluido.
- **Ver lo gastado:** en el panel de Fly, sección *Billing*.

## Topes que ya vienen puestos

- Máximo 150 habitantes vivos y 3 habitantes nuevos por IP por hora.
- 40 pedidos por IP cada 10 segundos.
- 40 observadores en vivo a la vez.
- 300 conexiones simultáneas: Fly corta las que sobran antes de que lleguen al juego.
- El observador en vivo manda solo lo que cambió, comprimido: unos 20 MB por día por cada persona mirando todo el día.

## Publicación automática

Cada vez que algo entra a `main` (por ejemplo, al aprobar una PR), GitHub corre las pruebas y, si pasan, publica el mundo y después los enanos (`.github/workflows/deploy.yml`). No hace falta correr `fly deploy` a mano.

Para que funcione, el repositorio necesita dos secretos con tokens de deploy de Fly, uno por app. Se crean una sola vez:

1. `fly tokens create deploy -a hondura-axon` y guardar lo que imprime como secreto `FLY_TOKEN_WORLD` en GitHub (Settings → Secrets and variables → Actions → New repository secret).
2. `fly tokens create deploy -a hondura-enanos-axon` y guardarlo como `FLY_TOKEN_AGENTS`.

Cada token solo sirve para publicar su propia app. Si alguno se filtra, se revoca con `fly tokens revoke` y se crea otro.

Para ver cómo va una publicación, o lanzarla a mano: pestaña **Actions** del repositorio → "Publicar en Fly".
