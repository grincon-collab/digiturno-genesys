# Digiturno · Demo con Genesys Cloud

Página estática (HTML + JavaScript, sin dependencias ni build) que registra un turno y lo envía a Genesys Cloud
como un **workitem** (`POST /api/v2/taskmanagement/workitems`), con el mismo cuerpo del Data Action
`WTL_WorkAutomation_Alert`.

| Archivo      | Qué contiene                                         |
|--------------|------------------------------------------------------|
| `index.html` | Pantalla y estilos                                   |
| `app.js`     | Token OAuth, consecutivo y envío del workitem        |
| `config.js`  | Valores fijos no sensibles (estado, grupo, plataforma) |
| `server.js`  | Servidor local: pide el token y crea el workitem desde el servidor |
| `worker.js`  | Lo mismo que `server.js`, publicado en Cloudflare para la URL pública |

## Datos sensibles

El repositorio **no contiene** credenciales ni identificadores de la organización. Se ingresan en la página
**Configuración** (`#/configuracion`) cada vez que se hace una prueba:

- Región
- Client ID y Client Secret (cliente OAuth **Client Credentials**)
- Worktype ID (`typeId`) y Queue ID (`queueId`)

Viven **solo en memoria** (no en `localStorage`, `sessionStorage` ni cookies) y se eliminan:

- al generar el turno (la prueba quedó ejecutada),
- al pulsar **Eliminar**,
- al recargar o cerrar la página.

El cliente OAuth necesita un rol con permiso para crear workitems (`Workitems > Workitem > Add`) sobre esa cola.

## Cómo funciona

1. En **Configuración** se ingresan las credenciales y se pulsa **Guardar y validar** (se pide el token).
   También se puede usar el **modo simulación**, que no llama a Genesys.
2. En **Solicitar turno** se llena nombre, correo y servicio y se pulsa **Generar mi turno**.
3. Se crea el workitem, se muestra el consecutivo y las credenciales se eliminan.
   Para otra prueba se vuelven a ingresar.

| Campo Genesys          | Valor              |
|------------------------|--------------------|
| `client_text`          | `Nombre <correo>`  |
| `servicio_text`        | Servicio escrito   |
| `estado_text`          | `Abierto`          |
| `interest_group_text`  | `ITX`              |
| `platform_text`        | `plataforma1`      |

## Ejecutar localmente (prueba real con Client Credentials)

Genesys **no permite** pedir un token Client Credentials desde el navegador (CORS). Por eso, para la prueba
real se usa el servidor local, que hace las llamadas a Genesys desde el equipo. Requiere Node.js 18 o superior,
sin instalar nada más:

```bash
node server.js
```

Abre `http://localhost:8080/`. La página detecta el servidor y lo indica en **Configuración**
("Servidor local activo"). El servidor solo escucha en `127.0.0.1` y no guarda credenciales ni tokens.

## Publicación

GitHub Pages desde la rama `main`, carpeta raíz: https://grincon-collab.github.io/digiturno-genesys/

En la URL pública, las llamadas a Genesys pasan por el intermediario `worker.js`, publicado gratis en
Cloudflare Workers (`proxyUrl` en `config.js`). Hace lo mismo que `server.js`, no guarda nada y solo
acepta llamadas desde `https://grincon-collab.github.io`.

Para publicar un cambio del intermediario:

```bash
npx wrangler deploy worker.js --name digiturno-genesys-proxy --compatibility-date 2026-12-01
```
