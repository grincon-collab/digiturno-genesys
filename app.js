(() => {
  "use strict";

  const cfg = window.DIGITURNO_CONFIG;
  const COUNTER_KEY = "digiturno.counter";
  const REGIONS = [
    "mypurecloud.com", "use2.us-gov-pure.cloud", "usw2.pure.cloud", "cac1.pure.cloud", "sae1.pure.cloud",
    "mypurecloud.ie", "euw2.pure.cloud", "mypurecloud.de", "euc2.pure.cloud", "mec1.pure.cloud",
    "aps1.pure.cloud", "apne2.pure.cloud", "mypurecloud.jp", "apne3.pure.cloud", "mypurecloud.com.au",
  ];

  const $ = (id) => document.getElementById(id);

  // Credenciales de la prueba: SOLO en memoria. Nunca en localStorage/sessionStorage/cookies.
  // Se eliminan al generar el turno, al pulsar "Eliminar" o al recargar/cerrar la página.
  let conn = null;  // { region, clientId, clientSecret, typeId, queueId } | { simulated: true }
  let token = null; // { value, expiresAt }
  let wiped = false;
  // Las llamadas a Genesys las hace un servidor (Genesys no permite pedir el token
  // Client Credentials desde el navegador):
  //  - "local":   node server.js (misma dirección de la página)
  //  - "público": el intermediario de config.js (proxyUrl), usado desde GitHub Pages
  let serverBase = null; // null = sin servidor (llamada directa)
  let serverKind = "";
  const viaServer = () => serverBase !== null;

  async function serverCall(route, payload) {
    const res = await fetch(serverBase + route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Error del servidor local (HTTP ${res.status}).`);
    return data;
  }

  function wipe() {
    conn = null;
    token = null;
    $("conn-form").reset();
  }

  async function getToken(c, force = false) {
    if (!force && token && token.expiresAt - 30_000 > Date.now()) return token.value;
    const res = await fetch(`https://login.${c.region}/oauth/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${c.clientId}:${c.clientSecret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ grant_type: "client_credentials" }),
    });
    if (!res.ok) throw new Error(`Genesys rechazó las credenciales (HTTP ${res.status}). Revisa región, Client ID y Secret.`);
    const data = await res.json();
    token = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    return token.value;
  }

  // ---------- Turnos ----------
  function nextTicketNumber() {
    const n = (parseInt(localStorage.getItem(COUNTER_KEY) || "0", 10) || 0) + 1;
    localStorage.setItem(COUNTER_KEY, String(n));
    return String(n).padStart(4, "0");
  }

  function validate({ name, email, service }) {
    if (name.length < 2 || name.length > 100) return "Escribe tu nombre completo.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return "Escribe un correo válido.";
    if (service.length < 2 || service.length > 200) return "Escribe el servicio que necesitas.";
    return "";
  }

  // ---------- Workitem (mismo cuerpo que el Data Action WTL_WorkAutomation_Alert) ----------
  function buildWorkitem(ticket) {
    return {
      name: cfg.workitemName,
      typeId: conn.simulated ? "<typeId>" : conn.typeId,
      queueId: conn.simulated ? "<queueId>" : conn.queueId,
      customFields: {
        client_text: `${ticket.name} <${ticket.email}>`,
        estado_text: cfg.defaults.estado,
        interest_group_text: cfg.defaults.interestGroup,
        platform_text: cfg.defaults.platform,
        servicio_text: ticket.service,
      },
    };
  }

  async function createWorkitem(ticket) {
    const body = buildWorkitem(ticket);
    if (conn.simulated) {
      await new Promise((r) => setTimeout(r, 400));
      return { id: "SIMULADO", body };
    }
    const c = conn;
    if (viaServer()) {
      const result = await serverCall("api/workitem", { conn: c, workitem: body });
      return { id: result.id, body };
    }
    const send = async (force) =>
      fetch(`https://api.${c.region}/api/v2/taskmanagement/workitems`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await getToken(c, force)}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    const result = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Genesys respondió HTTP ${res.status}${result?.message ? `: ${result.message}` : ""}`);
    return { id: result?.id, body };
  }

  // ---------- UI ----------
  function showError(el, message) {
    el.textContent = message;
    el.hidden = !message;
  }

  function render() {
    const view = location.hash === "#/configuracion" ? "config" : "turno";
    $("view-config").hidden = view !== "config";
    $("view-turno").hidden = view !== "turno";
    $("crumb").textContent = view === "config" ? "Configuración" : "Solicitar turno";
    document.querySelectorAll(".nav").forEach((a) => a.classList.toggle("active", a.dataset.view === view));

    $("session-pill").innerHTML = !conn
      ? '<span class="dot off"></span>Sin credenciales'
      : conn.simulated
        ? '<span class="dot warn"></span>Modo simulación <button id="pill-wipe" type="button">Salir</button>'
        : `<span class="dot"></span>Prueba lista · ${conn.region} <button id="pill-wipe" type="button">Eliminar</button>`;
    $("pill-wipe")?.addEventListener("click", () => { wipe(); wiped = false; render(); });

    // Configuración
    $("mode-note").className = viaServer() ? "info wiped" : "info warn";
    $("mode-note").textContent = viaServer()
      ? serverKind === "local"
        ? "Servidor local activo: el token se pide desde el servidor de este equipo."
        : "Intermediario público activo: el token se pide desde el servidor, no desde el navegador."
      : "Sin servidor local: Genesys no permite pedir un token Client Credentials desde el navegador. " +
        "Para la prueba real ejecuta la demo con «node server.js» (ver README).";
    const real = conn && !conn.simulated;
    $("conn-ready").hidden = !real;
    $("conn-card").hidden = !!real;
    if (real) $("conn-ready-detail").textContent = `Región ${conn.region} · token validado. Se eliminarán al generar el turno.`;

    // Solicitar turno
    const issued = !$("success").hidden;
    $("need-card").hidden = !!conn || issued;
    $("wiped-note").hidden = !wiped;
    $("form-card").hidden = !conn || issued;
    $("sim-note").hidden = !conn?.simulated;
  }

  async function onConnect(event) {
    event.preventDefault();
    const c = {
      region: $("c-region").value,
      clientId: $("c-client").value.trim(),
      clientSecret: $("c-secret").value,
      typeId: $("c-type").value.trim(),
      queueId: $("c-queue").value.trim(),
    };
    if (!c.clientId || !c.clientSecret || !c.typeId || !c.queueId) {
      showError($("conn-error"), "Completa todos los campos.");
      return;
    }
    const button = $("connect");
    button.disabled = true;
    button.textContent = "Validando credenciales…";
    try {
      if (viaServer()) await serverCall("api/validate", { conn: c });
      else await getToken(c, true);
      conn = c;
      wiped = false;
      $("conn-form").reset();
      showError($("conn-error"), "");
      render();
    } catch (err) {
      token = null;
      showError($("conn-error"), err instanceof TypeError ? "No se pudo contactar a Genesys. Revisa la región." : err.message);
    } finally {
      button.disabled = false;
      button.textContent = "Guardar y validar";
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    const ticket = {
      name: $("name").value.trim(),
      email: $("email").value.trim().toLowerCase(),
      service: $("service").value.trim(),
    };
    const invalid = validate(ticket);
    showError($("form-error"), invalid);
    if (invalid) return;

    const button = $("submit");
    button.disabled = true;
    button.textContent = "Generando tu turno…";
    try {
      const workitem = await createWorkitem(ticket);
      const number = nextTicketNumber();
      $("success-name").textContent = ticket.name;
      $("success-service").textContent = ticket.service;
      $("success-number").textContent = number;
      $("preview-number").textContent = number;
      $("preview-caption").textContent = "Solicitud registrada";
      $("workitem-id").textContent = workitem.id || "(sin id)";
      $("workitem-body").textContent = JSON.stringify(workitem.body, null, 2);
      $("success").hidden = false;
      // Prueba ejecutada: se eliminan las credenciales (el modo simulación se mantiene).
      if (!conn.simulated) { wipe(); wiped = true; }
      render();
    } catch (err) {
      showError($("form-error"), err.message || "No pudimos registrar tu turno. Intenta nuevamente.");
    } finally {
      button.disabled = false;
      button.textContent = "Generar mi turno";
    }
  }

  function reset() {
    $("ticket-form").reset();
    showError($("form-error"), "");
    $("success").hidden = true;
    $("preview-number").textContent = "— — — —";
    $("preview-caption").textContent = "Tu número se generará al confirmar";
    render();
  }

  $("c-region").innerHTML = REGIONS.map((r) => `<option value="${r}">${r}</option>`).join("");
  $("cfg-status").textContent = cfg.defaults.estado;
  $("cfg-group").textContent = cfg.defaults.interestGroup;
  $("cfg-platform").textContent = cfg.defaults.platform;
  $("platform-pill").lastChild.textContent = cfg.defaults.platform;
  $("conn-form").addEventListener("submit", onConnect);
  $("wipe").addEventListener("click", () => { wipe(); wiped = false; render(); });
  $("simulate").addEventListener("click", () => { conn = { simulated: true }; wiped = false; render(); });
  $("ticket-form").addEventListener("submit", onSubmit);
  $("again").addEventListener("click", reset);
  $("help-toggle").addEventListener("click", () => {
    const open = $("help-text").hidden;
    $("help-text").hidden = !open;
    $("help-toggle").setAttribute("aria-expanded", String(open));
  });
  window.addEventListener("hashchange", render);
  render();
  const healthy = (base) =>
    fetch(base + "api/health").then((r) => r.ok && r.json()).then((d) => !!d?.ok).catch(() => false);
  (async () => {
    if (await healthy("")) [serverBase, serverKind] = ["", "local"];
    else if (cfg.proxyUrl && (await healthy(cfg.proxyUrl.replace(/\/*$/, "/"))))
      [serverBase, serverKind] = [cfg.proxyUrl.replace(/\/*$/, "/"), "público"];
    render();
  })();
})();
