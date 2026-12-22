// Intermediario público de la demo (Cloudflare Worker).
// Hace lo mismo que server.js: pide el token Client Credentials y crea el workitem
// desde el servidor, porque Genesys no permite pedir ese token desde el navegador.
// No guarda credenciales ni tokens. Solo acepta llamadas desde los orígenes permitidos.
//
// Publicar:  npx wrangler deploy worker.js --name digiturno-genesys-proxy --compatibility-date 2026-12-01

const ALLOWED_ORIGINS = ["https://grincon-collab.github.io"];
const REGION = /^(mypurecloud\.(com|ie|de|jp|com\.au)|[a-z0-9]+\.pure\.cloud|use2\.us-gov-pure\.cloud)$/;

function cors(origin) {
  return ALLOWED_ORIGINS.includes(origin)
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      }
    : {};
}

function json(status, data, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(origin) },
  });
}

async function getToken(c) {
  const res = await fetch(`https://login.${c.region}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${c.clientId}:${c.clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    const err = new Error(`Genesys rechazó las credenciales (HTTP ${res.status}). Revisa región, Client ID y Secret.`);
    err.status = 401;
    throw err;
  }
  return (await res.json()).access_token;
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    const { pathname } = new URL(request.url);

    if (!ALLOWED_ORIGINS.includes(origin)) return json(403, { message: "Origen no permitido." }, origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method === "GET" && pathname === "/api/health") return json(200, { ok: true }, origin);
    if (request.method !== "POST") return json(405, { message: "Método no permitido." }, origin);

    try {
      const raw = await request.text();
      if (raw.length > 20_000) throw new Error("Solicitud demasiado grande.");
      const { conn, workitem } = JSON.parse(raw || "{}");
      if (!conn || !REGION.test(conn.region || "")) throw new Error("Región de Genesys inválida.");
      if (!conn.clientId || !conn.clientSecret) throw new Error("Faltan Client ID o Client Secret.");

      if (pathname === "/api/validate") {
        await getToken(conn);
        return json(200, { ok: true }, origin);
      }
      if (pathname === "/api/workitem") {
        const token = await getToken(conn);
        const r = await fetch(`https://api.${conn.region}/api/v2/taskmanagement/workitems`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(workitem),
        });
        const body = await r.json().catch(() => null);
        return json(r.status, r.ok ? { id: body?.id } : { message: body?.message || `HTTP ${r.status}` }, origin);
      }
      return json(404, { message: "Ruta no encontrada." }, origin);
    } catch (err) {
      const network = err instanceof TypeError;
      return json(err.status || (network ? 502 : 400), {
        message: network ? "El intermediario no pudo contactar a Genesys. Revisa la región." : err.message || "Error inesperado.",
      }, origin);
    }
  },
};
