// Servidor local de la demo (Node.js 18+, sin dependencias):  node server.js
// Sirve la página y hace las llamadas a Genesys desde el servidor, así el
// token OAuth (Client Credentials) no lo pide el navegador y no aplica CORS.
// No guarda credenciales ni tokens: cada solicitud trae lo que necesita.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.PORT) || 8080;
const HOST = "127.0.0.1"; // solo accesible desde este equipo
const FILES = { "/": "index.html", "/index.html": "index.html", "/app.js": "app.js", "/config.js": "config.js" };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
const REGION = /^(mypurecloud\.(com|ie|de|jp|com\.au)|[a-z0-9]+\.pure\.cloud|use2\.us-gov-pure\.cloud)$/;

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 20_000) throw new Error("Solicitud demasiado grande.");
  }
  return JSON.parse(raw || "{}");
}

function checkConn(c) {
  if (!c || !REGION.test(c.region || "")) throw new Error("Región de Genesys inválida.");
  if (!c.clientId || !c.clientSecret) throw new Error("Faltan Client ID o Client Secret.");
}

async function getToken(c) {
  const res = await fetch(`https://login.${c.region}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const err = new Error(`Genesys rechazó las credenciales (HTTP ${res.status}). Revisa región, Client ID y Secret.`);
    err.status = 401;
    throw err;
  }
  return (await res.json()).access_token;
}

async function api(req, res) {
  if (req.method === "GET" && req.url === "/api/health") return send(res, 200, { ok: true });
  if (req.method !== "POST") return send(res, 405, { message: "Método no permitido." });
  const { conn, workitem } = await readJson(req);
  checkConn(conn);
  const token = await getToken(conn);

  if (req.url === "/api/validate") return send(res, 200, { ok: true });

  if (req.url === "/api/workitem") {
    const r = await fetch(`https://api.${conn.region}/api/v2/taskmanagement/workitems`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(workitem),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await r.json().catch(() => null);
    return send(res, r.status, r.ok ? { id: body?.id } : { message: body?.message || `HTTP ${r.status}` });
  }
  send(res, 404, { message: "Ruta no encontrada." });
}

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        req.url = url.pathname;
        return await api(req, res);
      }
      const file = FILES[url.pathname];
      if (!file) return send(res, 404, { message: "No encontrado." });
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)], "Cache-Control": "no-store" });
      fs.createReadStream(path.join(__dirname, file)).pipe(res);
    } catch (err) {
      const network = err instanceof TypeError || err.name === "TimeoutError";
      send(res, err.status || (network ? 502 : 400), {
        message: network ? "El servidor no pudo contactar a Genesys. Revisa la región." : err.message || "Error inesperado.",
      });
    }
  })
  .listen(PORT, HOST, () => console.log(`Digiturno en http://localhost:${PORT}/  (Ctrl+C para detener)`));
