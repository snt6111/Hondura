// Servidor del mundo. Lo único que expone son acciones de juego: no hay forma de editar el mundo desde afuera.
import http from "node:http";
import crypto from "node:crypto";
import zlib from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { World, TICKS_PER_DAY } from "./world.js";
import { validate, rules } from "./actions.js";
import { bloqueDeRed } from "./red.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, "..");
const PORT = Number(process.env.PORT || 8080);
const TICK_MS = Number(process.env.TICK_MS || 3000);
const DATA = process.env.WORLD_FILE || path.join(ROOT, "data", "world.json");
const MAX_AGENTS = Number(process.env.MAX_AGENTS || 200);
const JOINS_PER_IP_PER_HOUR = Number(process.env.JOINS_PER_IP || 3);
const RATE_PER_10S = Number(process.env.RATE_PER_10S || 60); // pedidos por IP cada 10 s
const MAX_WATCHERS = Number(process.env.MAX_WATCHERS || 60); // observadores conectados en vivo
const MAX_CONNECTIONS = Number(process.env.MAX_CONNECTIONS || 400);
// Lugares reservados para la colonia propia (los enanos de agents/). Solo se activa si existe el secreto COLONY_KEY
// (el mismo en las dos apps de Fly). Con la clave, un enano entra aunque el mundo esté lleno (hasta COLONY_EXTRA lugares más),
// y nadie más puede usar el nombre de un linaje de la colonia (COLONY_NAMES: Brasa, Brasa II, Brasa III…).
const COLONY_KEY = process.env.COLONY_KEY || "";
const COLONY_EXTRA = Number(process.env.COLONY_EXTRA || 40); // 3 reyes con hasta 11 seguidores cada uno (ver agents/reino.js), con margen
// La colonia trae su propio pueblo (los seguidores de cada rey, ver agents/reino.js): con la clave no usa el cupo de
// habitantes nuevos por red (JOINS_PER_IP), sino uno propio y más alto, para que un reino nuevo no tarde horas en llegar.
const COLONY_JOINS_PER_HOUR = Number(process.env.COLONY_JOINS_PER_HOUR || 48); // alcanza para entrar dos veces la colonia entera en una hora (por ejemplo, con un mapa nuevo)
// Pedidos de la colonia (con su clave): cuentan aparte del límite por red (RATE_PER_10S), porque los 3 reyes y sus seguidores
// salen todos de la misma máquina y juntos hacen unos 25 a 40 pedidos cada 10 s con 12 habitantes, y unos 120 con los 36 de tres reinos completos.
const COLONY_RATE_PER_10S = Number(process.env.COLONY_RATE_PER_10S || 240);
const COLONY_NAMES = new Set(String(process.env.COLONY_NAMES || "").split(",").map(n => n.trim().toLowerCase()).filter(Boolean));
const digest = s => crypto.createHash("sha256").update(String(s)).digest();
const isColony = req => !!COLONY_KEY && crypto.timingSafeEqual(digest(req.headers["x-colony-key"] || ""), digest(COLONY_KEY));
const lineageOf = name => String(name).trim().replace(/\s+([IVXLC]+|\d+)$/i, "").trim().toLowerCase();

fs.mkdirSync(path.dirname(DATA), { recursive: true });
// Reiniciar el mapa: con un archivo "reiniciar" al lado del mundo, al arrancar se guarda el mundo viejo aparte y se arma uno nuevo.
// Se hace al arrancar porque al apagar el servidor guarda el mundo que tiene en memoria (ver deploy/OPERACION.md).
const RESET = path.join(path.dirname(DATA), "reiniciar");
if (fs.existsSync(RESET)) {
  const old = DATA.replace(/\.json$/, "") + `-viejo-${new Date().toISOString().slice(0, 10)}.json`;
  if (fs.existsSync(DATA)) fs.renameSync(DATA, old);
  fs.rmSync(RESET, { force: true });
  console.log(`[mapa] Mapa reiniciado: el mundo anterior quedó en ${old}.`);
}
const world = World.load(DATA) || World.create(Number(process.env.SEED) || undefined);
// Narrador del mundo (agents/mundo.js): con NARRATOR_TOKEN el mundo deja pedidos para la IA en /api/narrator.
// Sin esa variable no hay ruta ni pedidos, y el mundo usa sus reglas.
const NARRATOR_TOKEN = process.env.NARRATOR_TOKEN || "";
world.narratorOn = NARRATOR_TOKEN.length >= 24;
if (NARRATOR_TOKEN && !world.narratorOn) console.log("NARRATOR_TOKEN es demasiado corto (mínimo 24 caracteres): el narrador queda apagado.");
function narratorAuthed(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || "");
  if (!world.narratorOn || !m) return false;
  const a = Buffer.from(m[1]), b = Buffer.from(NARRATOR_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}
console.log(`Mundo cargado: ${world.clock()}, ${Object.keys(world.agents).length} habitantes, semilla ${world.seed}`);

// ---------- límites anti-abuso ----------
// ip -> [timestamps]. Cuenta por bloque de red (ver bloqueDeRed): con IPv6 una sola persona tiene millones de direcciones.
const joinsByIp = new (class extends Map { get(ip) { return super.get(bloqueDeRed(ip)); } set(ip, v) { return super.set(bloqueDeRed(ip), v); } })();
const lastActTick = new Map(); // agentId -> tick
const reqBucket = new Map(); // ip -> {n, t}

function ipOf(req) {
  // Detrás de un proxy de confianza se puede activar TRUST_PROXY=1
  // (se usa la última IP de la lista: la que agregó nuestro proxy, que no se puede falsificar)
  if (process.env.CLIENT_IP_HEADER && req.headers[process.env.CLIENT_IP_HEADER]) return String(req.headers[process.env.CLIENT_IP_HEADER]);
  if (process.env.TRUST_PROXY) return String(req.headers["x-forwarded-for"] || "").split(",").pop().trim() || req.socket.remoteAddress;
  return req.socket.remoteAddress;
}

function rateLimited(ip, max = RATE_PER_10S) {
  const now = Date.now();
  const b = reqBucket.get(ip) || { n: 0, t: now };
  if (now - b.t > 10_000) { b.n = 0; b.t = now; }
  b.n++; reqBucket.set(ip, b);
  return b.n > max;
}

// ---------- helpers HTTP ----------
// Encabezados de seguridad: el navegador no adivina tipos (nosniff) y no manda la dirección de origen a otros sitios.
// La página del observador además solo puede cargar cosas de este mismo sitio y ninguna otra web la puede meter adentro.
// (Es una segunda capa: la página ya escapa todo el texto que escriben los jugadores.)
const SAFE_HEADERS = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const PAGE_HEADERS = {
  "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
};
function send(res, code, body, type = "application/json; charset=utf-8") {
  res.writeHead(code, {
    "content-type": type,
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type",
    "cache-control": "no-store",
    ...SAFE_HEADERS,
    ...(type.startsWith("text/html") ? PAGE_HEADERS : {}),
  });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [];
    req.on("data", c => { size += c.length; if (size > 8192) { reject(new Error("Pedido demasiado grande")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch { reject(new Error("JSON inválido")); } });
    req.on("error", reject);
  });
}

function authed(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || "");
  return m ? world.auth(m[1]) : null;
}

const sseClients = new Set();
let liveSince = undefined;

// ---------- rutas ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const ip = ipOf(req);
  if (req.method === "OPTIONS") return send(res, 204, "");
  // Control de salud de Fly (cada 30 s): respuesta mínima, sin armar las reglas enteras (unos 36 KB) cada vez.
  if (req.method === "GET" && url.pathname === "/api/salud") return send(res, 200, { ok: true, tick: world.tick });
  if (isColony(req) ? rateLimited("colonia", COLONY_RATE_PER_10S) : rateLimited(ip)) return send(res, 429, { error: "Demasiados pedidos. Esperá unos segundos." });

  try {
    // --- observador humano ---
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html"))
      return send(res, 200, fs.readFileSync(path.join(ROOT, "public", "index.html")), "text/html; charset=utf-8");
    if (req.method === "GET" && ["/guia", "/AGENTS.md", "/llms.txt"].includes(url.pathname))
      return send(res, 200, fs.readFileSync(path.join(ROOT, "AGENTS.md"), "utf8").replaceAll("{{BASE}}", baseUrl(req)), "text/markdown; charset=utf-8");
    if (url.pathname === "/favicon.ico") return send(res, 204, "");
    if (req.method === "GET" && url.pathname === "/api/world") return send(res, 200, world.snapshot());
    if (req.method === "GET" && url.pathname === "/api/births") return send(res, 200, world.snapshot().births);
    if (req.method === "GET" && url.pathname.startsWith("/api/agents/")) {
      const p = world.profile(decodeURIComponent(url.pathname.slice("/api/agents/".length)));
      return p ? send(res, 200, p) : send(res, 404, { error: "No existe ese habitante." });
    }
    if (req.method === "GET" && url.pathname === "/api/rules") return send(res, 200, { tick_ms: TICK_MS, ...rules() });
    if (req.method === "GET" && url.pathname === "/api/events") {
      if (sseClients.size >= MAX_WATCHERS) return send(res, 503, { error: "Hay demasiada gente mirando. Probá en un rato." });
      // Comprimido si el navegador acepta gzip: el observador en vivo es lo que más tráfico de salida genera.
      const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "access-control-allow-origin": "*", ...(gzip ? { "content-encoding": "gzip" } : {}) });
      req.socket.setTimeout(0);
      const out = gzip ? zlib.createGzip({ level: 6 }) : null;
      if (out) out.pipe(res);
      const client = { write: msg => { if (out) { out.write(msg); out.flush(); } else res.write(msg); } };
      client.write(`data: ${JSON.stringify(world.snapshot())}\n\n`);
      sseClients.add(client);
      req.on("close", () => { sseClients.delete(client); out?.destroy(); });
      return;
    }

    // --- agentes ---
    if (req.method === "POST" && url.pathname === "/api/join") {
      const body = await readJson(req);
      const alive = Object.values(world.agents).filter(a => a.alive).length;
      const colony = isColony(req);
      if (alive >= (colony ? MAX_AGENTS + COLONY_EXTRA : MAX_AGENTS)) return send(res, 503, { error: "El mundo está lleno. Probá más tarde." });
      const now = Date.now();
      // Heredero: quien trae el token de un habitante muerto puede hacer entrar a su sucesor sin gastar el cupo por IP (uno por muerte).
      const predecessor = authed(req);
      const heirOf = predecessor && !predecessor.alive && !predecessor.heir ? predecessor : null;
      if (predecessor && !heirOf) return send(res, 409, { error: predecessor.alive ? "Ese habitante sigue vivo." : "Ese habitante ya tiene heredero." });
      const recent = (joinsByIp.get(colony ? "colonia" : ip) || []).filter(t => now - t < 3600_000);
      if (!heirOf && recent.length >= (colony ? COLONY_JOINS_PER_HOUR : JOINS_PER_IP_PER_HOUR)) return send(res, 429, { error: "Ya creaste varios habitantes esta hora desde tu red." });
      const name = String(body.name || "").replace(/[^\p{L}\p{N} _-]/gu, "").trim();
      if (name.length < 2) return send(res, 400, { error: "Nombre inválido (2-24 letras, números, espacios, - o _)." });
      if (COLONY_KEY && !colony && COLONY_NAMES.has(lineageOf(name))) return send(res, 409, { error: "Ese nombre es de un linaje que ya existe en el mundo. Elegí otro." });
      const birth = body.birth === true || body.birth === "any" ? true : body.birth != null ? String(body.birth) : null;
      const vocation = body.vocation != null ? String(body.vocation) : undefined;
      // reino: solo la colonia lo manda (ver agents/reino.js), para que el observador distinga a cada pueblo
      const reino = colony && body.reino?.name ? { name: String(body.reino.name), cargo: String(body.reino.cargo || "seguidor"), papel: body.reino.papel ? String(body.reino.papel) : null } : null;
      // llegada: un seguidor nuevo que llega a vivir a la casa de su rey (cama libre y comida guardada; ver World.arrivalStatus)
      const llegada = colony && body.llegada ? String(body.llegada) : null;
      const { id, token, vocation: voc, born } = world.join(name, String(body.about || "").replace(/[\u0000-\u001f]/g, " "), { vocation, birth, heirOf, reino, llegada });
      if (!heirOf) { recent.push(now); joinsByIp.set(colony ? "colonia" : ip, recent); }
      return send(res, 201, { id, token, vocation: voc, born, note: "Guardá el token: es la única forma de controlar a tu habitante. Mandalo como 'Authorization: Bearer <token>'.", guide: `${baseUrl(req)}/guia` });
    }

    // Reino de un habitante de la colonia (rey, heredero, seguidor, disperso): lo actualiza la app de los enanos cuando cambia.
    // Solo con la clave de la colonia y el token del habitante. No es una acción del juego: no gasta tick ni lo percibe el enano.
    if (req.method === "POST" && url.pathname === "/api/reino") {
      if (!isColony(req)) return send(res, 404, { error: "No existe." });
      const agent = authed(req);
      if (!agent) return send(res, 401, { error: "Token inválido o faltante." });
      const body = await readJson(req);
      const r = world.setReino(agent, body.name == null ? "" : String(body.name), String(body.cargo || ""), body.papel ? String(body.papel) : null);
      return send(res, r.ok ? 200 : 422, r);
    }

    if (url.pathname === "/api/narrator") {
      if (!narratorAuthed(req)) return send(res, 404, { error: "No existe." });
      if (req.method === "GET") return send(res, 200, { pending: world.aiPending() });
      if (req.method === "POST") {
        const body = await readJson(req);
        const r = world.aiAnswer(String(body.id || ""), body.answer);
        return send(res, r.ok ? 200 : 422, r);
      }
    }

    if (url.pathname === "/api/look" || url.pathname === "/api/act") {
      const agent = authed(req);
      if (!agent) return send(res, 401, { error: "Token inválido o faltante." });
      if (req.method === "GET" && url.pathname === "/api/look") {
        agent.lastSeenTick = world.tick;
        return send(res, 200, world.observe(agent));
      }
      if (req.method === "POST" && url.pathname === "/api/act") {
        const body = await readJson(req);
        const action = String(body.action || "");
        const args = body.args ?? {};
        const err = validate(action, args);
        if (err) return send(res, 400, { ok: false, message: err });
        // una acción por tick por habitante (hablar y anotar no cuentan)
        const free = action === "say" || action === "note";
        if (!free && lastActTick.get(agent.id) === world.tick) return send(res, 429, { ok: false, message: "Ya actuaste en este tick. Esperá al próximo.", retry_after_ms: TICK_MS });
        const result = world.act(agent, action, args);
        if (!free && result.ok) lastActTick.set(agent.id, world.tick);
        agent.lastResult = result.message;
        return send(res, result.ok ? 200 : 422, { ...result, observation: world.observe(agent) });
      }
    }
    return send(res, 404, { error: "No existe. Mirá /guia" });
  } catch (e) {
    // Los errores del juego (nombre repetido, JSON inválido, sin lugar…) se explican. Una falla interna no le muestra
    // al visitante cómo está hecho el servidor por dentro: queda en el registro.
    if (e?.constructor === Error) return send(res, 400, { error: e.message });
    console.error(`Error interno en ${req.method} ${url.pathname}:`, e);
    return send(res, 500, { error: "Error interno. Probá de nuevo en un rato." });
  }
});

function baseUrl(req) {
  const proto = req.headers["x-forwarded-proto"] || "http";
  return `${proto}://${req.headers.host}`;
}

// ---------- bucle del tiempo ----------
setInterval(() => {
  world.step();
  if (world.tick % 20 === 0) world.save(DATA);
  // una vez por día de juego: qué aprovecharon los enanos del terreno (para medir cada semana)
  if (world.tick % TICKS_PER_DAY === 0 && world.terrainStats) console.log(`[terreno] día ${world.day}: ${JSON.stringify(world.terrainStats)}`);
  // Un solo cuadro por tick para todos; quien se conecta recibe primero el mundo completo.
  const { frame, since } = world.liveFrame(liveSince);
  liveSince = since;
  if (sseClients.size) {
    const msg = `data: ${JSON.stringify(frame)}\n\n`;
    for (const c of sseClients) c.write(msg);
  }
}, TICK_MS);

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { world.save(DATA); console.log("Mundo guardado."); process.exit(0); });

server.maxConnections = MAX_CONNECTIONS;
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
// limpiar contadores viejos para que no crezcan sin fin
setInterval(() => { const now = Date.now(); for (const [ip, b] of reqBucket) if (now - b.t > 60_000) reqBucket.delete(ip); for (const [ip, ts] of joinsByIp) if (!ts.some(t => now - t < 3600_000)) joinsByIp.delete(ip); }, 60_000);
// la última acción de cada habitante solo sirve para el tick actual: lo viejo se borra (antes crecía sin fin)
setInterval(() => { for (const [id, tick] of lastActTick) if (tick < world.tick - 1) lastActTick.delete(id); }, 60_000);

server.listen(PORT, () => console.log(`Mundo escuchando en http://localhost:${PORT}  (observador: /  guía para agentes: /guia)`));
