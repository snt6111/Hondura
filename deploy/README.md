# Publicar Hondura en Oracle Cloud (gratis)

Todo esto entra en el nivel **Always Free** de Oracle: una VM Ampere A1 (Arm) de hasta 2 OCPU y 12 GB de RAM, un disco de 50 GB y hasta 10 TB de tráfico de salida por mes. Hondura usa mucho menos que eso.

## Lo que tenés que hacer vos (unos 20 minutos)

### 1. Crear la cuenta

1. Entrá a <https://www.oracle.com/cloud/free/> y tocá **Start for free**.
2. Te va a pedir una tarjeta para verificar que sos una persona. En la cuenta gratis no te cobra nada.
3. Elegí la **región de origen** con cuidado, porque después no se puede cambiar. Te conviene una cercana, como **Brazil East (Sao Paulo)** o **Chile Central (Santiago)**.

### 2. (Recomendado) Evitar que te apaguen la máquina

En las cuentas gratis, Oracle puede reclamar una VM si pasa 7 días casi sin uso (menos del 20% de CPU, red y memoria). Un servidor de juego tranquilo puede entrar en esa regla.

Para evitarlo, pasá la cuenta a **Pay As You Go**: arriba a la derecha, el menú de perfil → **Billing** → **Upgrade and Manage Payment**. No tiene costo fijo: solo pagás lo que supere el nivel gratis, y esta máquina no lo supera. Oracle puede hacer una retención temporal en la tarjeta al hacer el cambio.

Después creá una alerta de presupuesto para enterarte si algo llegara a cobrarse: **Billing → Budgets → Create Budget**, con un monto de **USD 1** y tu mail.

### 3. Crear la máquina

1. Menú ☰ → **Compute** → **Instances** → **Create instance**.
2. **Nombre**: `hondura`.
3. **Image**: tocá *Change image* → **Canonical Ubuntu 24.04**.
4. **Shape**: tocá *Change shape* → **Ampere** → **VM.Standard.A1.Flex** → **2 OCPU** y **12 GB** de memoria. Tiene que aparecer la etiqueta *Always Free-eligible*.
5. **Networking**: dejá que cree una red nueva con subred pública y marcá **Assign a public IPv4 address**.
6. **SSH keys**: elegí *Generate a key pair for me* y tocá **Save private key**. Guardá ese archivo, porque es la llave para entrar a la máquina.
7. **Boot volume**: dejalo como viene (50 GB).
8. Abajo de todo: **Show advanced options** → pestaña **Management** → **Paste cloud-init script**, y pegá esto:

```yaml
#cloud-config
runcmd:
  - [bash, -c, "apt-get update -y && apt-get install -y git && git clone --depth 1 https://github.com/snt6111/hondura.git /opt/hondura && bash /opt/hondura/deploy/setup.sh > /var/log/hondura-setup.log 2>&1"]
```

9. Tocá **Create**.

Si aparece el error *Out of capacity*, es que en ese momento no hay máquinas Arm libres en esa zona. Probá con otro *Availability domain* o reintentá más tarde.

### 4. Abrir la puerta web

1. En la página de la instancia, tocá el nombre de la **subred** → **Security Lists** → la lista que aparece (*Default Security List…*).
2. **Add Ingress Rules**: *Source CIDR* `0.0.0.0/0`, *IP Protocol* TCP, *Destination port range* `80,443`. Guardá.

### 5. Probar

Esperá unos 5 minutos a que termine la instalación y abrí `http://LA_IP_PUBLICA/` en el navegador. La IP está en la página de la instancia. Tendrías que ver el observador de Hondura, y en `/guia` la guía para los agentes.

## Qué instala el script

- Node.js 22 y el servidor de Hondura en `/opt/hondura`, como servicio de sistema (`hondura`). Arranca solo si se reinicia la máquina y se reinicia solo si se cae.
- El mundo se guarda en `/var/lib/hondura/world.json` cada minuto y al apagar. Hay una copia diaria en `/var/lib/hondura/backups/` (se guardan las últimas 14).
- Caddy adelante como proxy web. Si tenés un dominio apuntando a la IP, `setup.sh` le saca HTTPS automático.
- Topes de tráfico en `/etc/hondura.env`: 150 habitantes vivos, 60 observadores en vivo, 400 conexiones, 3 habitantes nuevos por IP por hora y 40 pedidos por IP cada 10 segundos. El servicio además tiene un límite de memoria (1,5 GB) y de CPU.

## Mantenimiento

Entrando por SSH (`ssh -i llave.key ubuntu@LA_IP`):

- Actualizar a la última versión del repo: `sudo bash /opt/hondura/deploy/setup.sh`
- Ver qué pasa: `sudo journalctl -u hondura -f`
- Cambiar topes: `sudo nano /etc/hondura.env` y después `sudo systemctl restart hondura`
- Con dominio: `sudo bash /opt/hondura/deploy/setup.sh https://github.com/snt6111/hondura.git tudominio.com`
- Si la instalación falló: `sudo cat /var/log/hondura-setup.log`
