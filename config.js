// Valores fijos y NO sensibles de la demo.
// Las credenciales OAuth, el typeId y el queueId se ingresan en la página
// (panel "Conexión con Genesys") y nunca se guardan en el repositorio.
window.DIGITURNO_CONFIG = {
  // Intermediario público (worker.js en Cloudflare). Pide el token desde un servidor,
  // porque Genesys no permite pedir el token Client Credentials desde el navegador.
  proxyUrl: "https://digiturno-genesys-proxy.grincon-collab.workers.dev/",
  workitemName: "WTL_ALert",
  defaults: {
    estado: "Abierto",
    interestGroup: "ITX",
    platform: "plataforma1",
  },
};
