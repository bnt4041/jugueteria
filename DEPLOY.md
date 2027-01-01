# Desplegar La Juguetería en un VPS

Todo va en Docker: el portal, los dos Ollama, la voz, el oído y la vista. En el servidor solo queda
publicado el portal, y solo para el propio servidor (`127.0.0.1:4600`).

**La Juguetería no tiene contraseña propia, y de serie tampoco usuarios.** Quien llega a ella puede
hablar con todos los bots y ver a quién conocen. No publiques el puerto 4600: entra por un túnel SSH o pon delante
HTTPS con contraseña.

## Qué hace falta

- Linux con Docker y Docker Compose 2.24 o posterior (`docker compose version`).
- Unos 8 GB de memoria libres y 20 GB de disco.
- No hace falta gráfica. En un VPS de 8 núcleos, llama3.2 escribe unos 16 tokens por segundo y lee
  unos 32: una respuesta corta se escribe en un par de segundos, la primera tarda bastante más.

## Instalar

En el VPS:

```bash
git clone https://github.com/bnt4041/jugueteria.git
cd jugueteria
cp .env.ejemplo .env
mkdir -p datos && sudo chown -R 1000:1000 datos   # el portal no corre como root
docker compose up -d --build                      # la primera vez baja varios GB
docker compose exec ollama ollama pull llama3.2   # el modelo, unos 2 GB
docker compose restart portal
```

Comprobar:

```bash
docker compose ps
curl -s http://127.0.0.1:4600/api/estado
```

La respuesta tiene que empezar por `"voz":{"hablar":true,"escuchar":true}`, decir
`"reconocer":true` en la vista y nombrar `llama3.2` como cerebro. El oído baja su modelo la primera
vez que arranca; si `escuchar` sale en `false`, espera un minuto.

## Entrar por un túnel SSH (recomendado)

No abre nada a internet y no necesita dominio. En tu PC:

```powershell
ssh -L 4700:127.0.0.1:4600 usuario@IP_DEL_VPS
```

Deja esa ventana abierta y entra en <http://localhost:4700>. Al ser `localhost`, el navegador deja
usar la cámara y el micrófono. Se usa el 4700 para no chocar con la Juguetería de tu PC.

## Entrar con un dominio, HTTPS y contraseña

Para usarla desde el móvil o sin túnel.

1. Apunta un dominio (o subdominio) a la IP del VPS y abre los puertos 80 y 443.
2. Saca el hash de la contraseña que quieras (la pide por teclado):

   ```bash
   docker run --rm -it caddy:2 caddy hash-password
   ```

3. En `.env`, quita la `#` y rellena:

   ```ini
   COMPOSE_PROFILES=web
   JUGUETERIA_DOMINIO=juguetes.ejemplo.com
   JUGUETERIA_USUARIO=nombre
   JUGUETERIA_CLAVE_HASH='el hash, entre comillas simples'
   ```

4. `docker compose up -d`

Caddy pide el certificado solo. Hay **una contraseña para todo**, así que dásela solo a quien pueda
ver todos los bots.

Si en el VPS ya hay otro proxy en los puertos 80 y 443, no actives el perfil `web`: en `.env` pon
solo `JUGUETERIA_DOMINIO`, y haz que tu proxy pida contraseña, dé HTTPS y mande a
`127.0.0.1:4600` conservando la cabecera `Host`.

## Privacidad y cookies

`/privacidad` y `/cookies` son públicas: el inicio de sesión tiene que dejarlas pasar, igual que la portada. Describen lo que
hace la aplicación hoy; si cambia lo que se guarda, a quién se envía o qué cookies hay, hay que actualizarlas.

## La demostración del cactus

La portada enlaza `/demo/cactus/`, una copia estática del cactus sin cámara, micrófono, tutor ni envíos. No sale de este
repositorio: en el servidor está en `/var/www/cactus-demo`, con su propio contenedor, y se rehace con `python3 construir.py`.
Sin ella, ese enlace no lleva a ningún sitio.

## Usuarios con cuenta de Google

Si delante pones un inicio de sesión que mande el correo en la cabecera `X-Forwarded-Email`
(por ejemplo [oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/) con Google), la Juguetería
puede distinguir usuarios. Se activa con la variable `JUGUETERIA_ADMIN` del portal:

```ini
JUGUETERIA_ADMIN=tu@correo.com   # varios, separados por comas
```

- El administrador ve todos los bots, los crea y dice quién usa cada uno (Taller → «Quién puede usarlo»).
- Los demás no crean bots y solo ven los que se les asignen. En ellos pueden hablar, entrenar y editar.
- Quien entra queda apuntado en `datos/usuarios.json`.
- En la sala **IA** se ponen las claves de los proveedores por API (quedan en `datos/claves.json`) y en **Consumo**
  se ve lo que gasta cada robot y cada persona (`datos/uso.jsonl`). La copia de `datos/` incluye las claves: guárdala
  como un secreto.

- En la raíz sale la portada (`web/portada/`), y la aplicación pasa a `/jugar`. Para que se vea sin entrar, el
  inicio de sesión tiene que dejar pasar solo `/`, `/portada/*`, `/favicon.svg`, `/privacidad` y `/cookies`.

**El portal se cree esa cabecera.** Define la variable solo si no se puede llegar a él sin pasar por
el inicio de sesión, y que este sustituya la cabecera que mande el navegador.

## Llevarte los bots de tu PC

`datos/` no está en el repositorio. Lleva las charlas, los documentos y los rasgos de las caras que
les hayas enseñado, así que trátalo como información personal. Con la Juguetería del PC parada,
desde `C:\aplicaciones\jugueteria`:

```powershell
scp -r datos usuario@IP_DEL_VPS:jugueteria/
```

Y en el VPS:

```bash
sudo chown -R 1000:1000 datos && docker compose restart portal
```

Los bots que ya existan en el VPS con el mismo identificador se sobrescriben. A partir de ahí son
dos copias independientes: lo que aprenda uno no pasa al otro.

## Actualizar y copiar

```bash
git pull && docker compose up -d --build               # actualizar
tar czf ~/jugueteria-$(date +%F).tgz datos             # copia de seguridad de los bots
```

## Si algo falla

| Síntoma | Qué mirar |
| --- | --- |
| Al crear un bot: «Algo ha fallado en el servidor», y el registro dice `EACCES` | Falta el `chown` de `datos/` |
| «No puedo hablar ahora» o «escuchar» | `docker compose logs boca` / `oido` |
| Contesta con el cerebro básico | Falta el `ollama pull`, o `docker compose logs ollama` |
| «Solo acceso local» | `JUGUETERIA_DOMINIO` no coincide con la dirección que usas |
| Cualquier otra cosa | `docker compose logs -f portal` |

Si hiciste la prueba de velocidad con el contenedor `ollama-prueba`, ya no hace falta:
`docker rm -f ollama-prueba && docker volume rm ollama-prueba`.
