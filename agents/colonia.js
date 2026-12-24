// Corre varios enanos de Claude contra un mundo de Hondura. Es un cliente externo más: usa la misma API pública que cualquiera.
//
//   ANTHROPIC_API_KEY=...  HONDURA_URL=https://tu-app.fly.dev  node agents/colonia.js
//
// Variables:
//   HONDURA_URL            dirección del mundo
//   HONDURA_MODEL          modelo de Claude (default claude-haiku-5-5, el más barato)
//   COLONIA_FILE           lista de enanos (default agents/colonia.json)
//   STATE_DIR              dónde se guardan los tokens de cada enano (default ./.colonia)
//   MIN_DECISION_SECONDS   mínimo de segundos entre decisiones de un mismo enano (default 60)
//   MAX_CALLS_PER_DAY      tope de llamadas al modelo por día, sumando todos los enanos (default 300).
//                          Se reparte a lo largo del día y se guarda una reserva para urgencias (peligro, hambre sin comida).
//   EAT_AT / SLEEP_AT      reflejos sin gastar llamadas: come solo con hambre >= EAT_AT (default 60) si tiene comida,
//                          y duerme solo con energía <= SLEEP_AT (default 15) si no hay peligro cerca
//   NIGHT_SLEEP_AT         de noche, un enano sin nada que hacer se acuesta con energía <= esto (default 60). Ver agents/piloto.js
//   REFLECT_EVERY          cada cuántas entradas nuevas del diario el enano reflexiona y actualiza sus lecciones (default 30, 0 = nunca)
//   SEGUIDORES             seguidores de cada rey (default 3). Trabajan por reglas, sin llamar al modelo. Ver agents/reino.js
//   MAX_PUEBLO             tope de seguidores vivos por reino (default 11). Después de los fundadores, llega gente solo si la
//                          casa del rey tiene cama libre y comida guardada (la regla es del mundo: World.arrivalStatus)
//   REINO_PAUSA_DIAS       después de que cae una estirpe (el rey muere sin heredero), cuántos días de juego tarda en volver,
//                          con un rey nuevo que trae las lecciones del que cayó (default 1, unos 7 minutos reales)
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { Memoria, Saber } from "./memoria.js";
import { Vinculos } from "./social.js";
import { lej } from "./pisos.js";
import { structuresBrief, recipesBrief, itemsBrief } from "./catalogo.js";
import { pilot, newPilotState, fleeFailed, askedAbout, PILOT_DEFAULTS } from "./piloto.js";
import { prepare, nextJob, jobRefused, newCapatazState, setPriorities, setMeta, metaView, WORKS, META_MAX, CAPATAZ_DEFAULTS } from "./capataz.js";
import * as R from "./reino.js"; // reinos: cada enano de Claude es un rey con su pueblo
import { fichasFor, fichasText } from "./fichas.js"; // consejos cortos según la situación

const BASE = process.env.HONDURA_URL || "http://localhost:8080";
const MODEL = process.env.HONDURA_MODEL || "claude-haiku-5-5";
const FILE = process.env.COLONIA_FILE || new URL("./colonia.json", import.meta.url).pathname;
const STATE = process.env.STATE_DIR || ".colonia";
const MIN_GAP = Number(process.env.MIN_DECISION_SECONDS || 60) * 1000;
const MAX_CALLS = Number(process.env.MAX_CALLS_PER_DAY || 300);
const REFLECT_EVERY = Number(process.env.REFLECT_EVERY ?? 30);
const EAT_AT = Number(process.env.EAT_AT || 60);
const SLEEP_AT = Number(process.env.SLEEP_AT || 15);
const PILOT = { ...PILOT_DEFAULTS, eatAt: EAT_AT, sleepAt: SLEEP_AT, nightSleepAt: Number(process.env.NIGHT_SLEEP_AT || PILOT_DEFAULTS.nightSleepAt) };
const RESERVE = 0.15; // parte del tope diario que queda para urgencias
const SEGUIDORES = Number(process.env.SEGUIDORES ?? R.SEGUIDORES);
const MAX_PUEBLO = Number(process.env.MAX_PUEBLO ?? R.MAX_PUEBLO);
const KING_CAPATAZ = { ...CAPATAZ_DEFAULTS, noJoin: true }; // el rey no trabaja el encargo de unirse a otra fortaleza: funda la suya
const KING_PILOT = { ...PILOT, fleeHealth: Math.max(PILOT.fleeHealth, 60) }; // el rey huye antes: si muere sin heredero, cae su estirpe
const CHAT_PER_HOUR = Number(process.env.CHAT_PER_HOUR ?? 4); // respuestas rápidas por hora y por enano cuando alguien lo nombra
// La red de seguridad del servidor (fallbacks) existe para Opus y Sonnet, no para Haiku.
const FALLBACK = /opus|sonnet|fable/.test(MODEL) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};

const client = new Anthropic();
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(STATE, { recursive: true });
const saber = new Saber(STATE);

// Registro de gasto del día. Separa la entrada sin caché, la caché leída, la caché escrita y la salida,
// y cuenta las llamadas por motivo (ritmo, peligro, charla, aviso, hambre, salud, reflexión).
// Se guarda en STATE/uso.json: un reinicio o un deploy no lo borra, y el tope del día sigue contando lo ya gastado.
// Precios en USD por millón de tokens (platform.claude.com/pricing, diciembre 2026), solo para estimar.
const PRICES = {
  "claude-haiku-5-5": { input: 0.10, write5m: 0.125, write1h: 0.20, read: 0.01, output: 0.50 },
  "claude-sonnet-5-5": { input: 2, write5m: 2.50, write1h: 4, read: 0.10, output: 10 },
  "claude-opus-5-5": { input: 4, write5m: 5, write1h: 8, read: 0.20, output: 20 },
};
const USAGE_FILE = path.join(STATE, "uso.json");
const newUsage = day => ({ day, calls: 0, input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, usd: 0, reasons: {}, pilot: {} });
let usage = (() => {
  const today = new Date().toISOString().slice(0, 10);
  try { const u = JSON.parse(fs.readFileSync(USAGE_FILE, "utf8")); if (u.day === today) return { ...newUsage(today), ...u }; } catch {}
  return newUsage(today);
})();
const fmtUsd = n => `USD ${n.toFixed(4)}`;
function usageSummary(u) {
  const reasons = Object.entries(u.reasons).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", ") || "ninguno";
  const pilot = Object.entries(u.pilot || {}).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", ");
  return `${u.calls} llamadas (${reasons}) · tokens: ${u.input} entrada sin caché, ${u.cacheRead} caché leída, ${u.cacheWrite5m + u.cacheWrite1h} caché escrita, ${u.output} salida${PRICES[MODEL] ? ` · ~${fmtUsd(u.usd)}` : ""}${pilot ? ` · piloto sin modelo: ${pilot}` : ""}`;
}
// Lo que el piloto automático y el capataz hicieron sin llamar al modelo, por tipo (comer, dormir, huir, juntar comida, capataz).
function countPilot(why) {
  rollDay();
  const kind = why === "capataz" ? "capataz" : why === "casa" ? "casa del reino" : why === "seguidor" ? "seguidores" : /^huir/.test(why) ? "huir" : /comida/.test(why) ? "juntar comida" : why === "hambre" ? "comer" : "dormir";
  usage.pilot ||= {};
  usage.pilot[kind] = (usage.pilot[kind] || 0) + 1;
  try { fs.writeFileSync(USAGE_FILE, JSON.stringify(usage)); } catch {}
}
function rollDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (usage.day !== today) { console.log(`[presupuesto] ${usage.day}: ${usageSummary(usage)}`); usage = newUsage(today); }
}
// Suma una respuesta de la API al registro y devuelve una línea corta para el log de esa llamada.
function track(res, reason) {
  rollDay();
  const u = res.usage || {};
  const read = u.cache_read_input_tokens || 0;
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const w5m = u.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens || 0) - w1h);
  const p = PRICES[MODEL];
  const usd = p ? (u.input_tokens * p.input + read * p.read + w5m * p.write5m + w1h * p.write1h + u.output_tokens * p.output) / 1e6 : 0;
  usage.calls++; usage.input += u.input_tokens || 0; usage.cacheRead += read; usage.cacheWrite5m += w5m; usage.cacheWrite1h += w1h;
  usage.output += u.output_tokens || 0; usage.usd += usd;
  usage.reasons[reason] = (usage.reasons[reason] || 0) + 1;
  try { fs.writeFileSync(USAGE_FILE, JSON.stringify(usage)); } catch {}
  return `${reason} · caché leída ${read}, escrita ${w5m + w1h}, sin caché ${u.input_tokens || 0}, salida ${u.output_tokens || 0}${p ? ` · ~${fmtUsd(usd)}` : ""}`;
}
// Cada hora, una línea con lo acumulado del día (para no esperar al cambio de día para ver el gasto).
setInterval(() => { rollDay(); if (usage.calls) console.log(`[presupuesto] ${usage.day} hasta ahora: ${usageSummary(usage)}`); }, 60 * 60_000).unref();

function budgetOk(urgent = true) {
  rollDay();
  return usage.calls < (urgent ? MAX_CALLS : MAX_CALLS * (1 - RESERVE));
}

// Ritmo: repartir las llamadas que quedan (sin la reserva) en lo que falta del día, entre todos los enanos.
// Así el tope no se gasta en unas horas y la colonia no queda muda (y con hambre) el resto del día.
let colonySize = 1;
function paceMs() {
  const now = new Date();
  const msLeft = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime();
  const callsLeft = Math.max(1, MAX_CALLS * (1 - RESERVE) - usage.calls);
  return Math.max(MIN_GAP, (msLeft * colonySize) / callsLeft);
}

import { REGLA, dicho, marcar, marcarAviso, autor, esPropio, setColonia } from "./ajeno.js";

// Lo que dice otro enano solo es novedad si te nombra (por tu nombre de pila: "Brasa" vale para "Brasa III").
// Lo que viene de habitantes de afuera (charla, trueques, regalos, propuestas) no despierta a nadie: si no, cualquiera podría
// gastar las decisiones de la colonia nombrando a un enano a cada rato. Con keepStrangers (el diario) se guarda igual,
// y el enano lo lee en su próxima decisión normal.
function chatter(text, myName, keepStrangers = false) {
  const who = autor(text);
  if (who && !keepStrangers && !esPropio(who)) return true;
  const d = dicho(text);
  if (!d || d.tipo !== "dice") return false;
  return !d.texto.toLowerCase().includes(myName.split(" ")[0].toLowerCase());
}

// Avisos que no apuran: quedan en el diario y se ven en la próxima decisión, pero no despiertan al enano.
// Subir de nivel, cosechas listas, regalos, el cambio de estación, ofertas cerradas, encargos cumplidos…
const QUIET = /^(Subiste a |Se te pudrió|Encontraste \S+: se puede sembrar|Se te curó|Los demás ahora te consideran|Empieza (el|la) |Tu cultivo de .+ está listo|Te bajó la fiebre|¡Encargo cumplido!|Te quedó una secuela|El mundo se agrandó|Tu oferta \S+ se cerró|¡Nació tu hijo|Vas a tener un hijo|Paraste con el escudo)| se unió a .+\.$| con tu enseñanza\.$| te dio \d+ | aceptó tu oferta | te trató la herida | le ofrece a | en el mercado a \d+ |^Tu orden \S+ del mercado venció|^Tu \S+ está muy gastado/;
const quiet = text => QUIET.test(String(text || ""));
// Avisos de peligro: no despiertan por sí solos porque el piloto ya mira las criaturas cercanas (huye o, si puede pelear, llama al modelo).
const DANGER_NEWS = /^Cortaste tu .+: hay una criatura peligrosa cerca\.$|^¡.+ te atacó!/;

// Observación más corta: sin la leyenda del mapa (va una sola vez en el sistema) ni campos vacíos.
// Todo lo que escribieron otros habitantes (lo que oyó, órdenes, crónica) va marcado como texto ajeno (ver ajeno.js).
function compact(o) {
  const c = structuredClone(o);
  if (c.map) delete c.map.legend;
  delete c.you?.vocation_effect;
  c.heard = heardFor(c.heard);
  if (c.my_fortress) {
    c.my_fortress.orders = (c.my_fortress.orders || []).map(x => ({ ...x, text: marcar(x.text) }));
    c.my_fortress.chronicle = (c.my_fortress.chronicle || []).map(marcar);
  }
  const prune = v => {
    if (Array.isArray(v)) return v.map(prune);
    if (v && typeof v === "object") {
      for (const k of Object.keys(v)) {
        v[k] = prune(v[k]);
        if (v[k] == null || v[k] === false || (Array.isArray(v[k]) && !v[k].length) || (typeof v[k] === "object" && !Array.isArray(v[k]) && !Object.keys(v[k]).length)) delete v[k];
      }
    }
    return v;
  };
  return prune(c);
}

// Lo que oyó, con techo: alguien podría llenar la bandeja a propósito (30 mensajes de 280 letras) para encarecer cada llamada.
// Quedan los últimos 15 avisos, y de ellos como mucho 6 dichos de otros y unas 1.500 letras de texto ajeno.
const HEARD_MAX = 15, SAID_MAX = 6, SAID_CHARS_MAX = 1500;
function heardFor(list) {
  const out = [];
  let said = 0, chars = 0;
  for (const h of (list || []).slice().reverse()) {
    if (out.length >= HEARD_MAX) break;
    const text = typeof h === "string" ? h : h.text || "";
    const d = dicho(text);
    if (d) { if (said >= SAID_MAX || chars + d.texto.length > SAID_CHARS_MAX) continue; said++; chars += d.texto.length; }
    out.unshift({ clock: h.clock, text: marcarAviso(text) });
  }
  return out;
}

async function api(p, body, token) {
  const r = await fetch(BASE + p, {
    method: body ? "POST" : "GET",
    // COLONY_KEY (secreto de Fly, el mismo que en el mundo): al entrar, el mundo le guarda lugar y nombre a la colonia,
    // y los pedidos de reyes y seguidores cuentan en un límite propio (COLONY_RATE_PER_10S), no en el de la red.
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(process.env.COLONY_KEY ? { "x-colony-key": process.env.COLONY_KEY } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json().catch(() => ({ error: `HTTP ${r.status}` }));
}

const rules = await api("/api/rules");
// Las esperas del juego están pensadas para el reloj publicado (un tick cada 3 s). Si el mundo va más rápido, como en
// npm run simular, se achican igual: si no, un rey recién coronado pasaba un día de juego sin moverse y se moría.
const RITMO = 3000 / rules.tick_ms, T0 = Date.now();
const reloj = () => T0 + (Date.now() - T0) * RITMO;
const pausa = ms => sleep(ms / RITMO);
const PAUSA_MS = Number(process.env.REINO_PAUSA_DIAS ?? R.PAUSA_DIAS) * 144 * rules.tick_ms; // 144 ticks por día de juego
const guide = `${await (await fetch(BASE + "/guia")).text()}\n\n${REGLA}`; // la regla del texto ajeno va en la parte fija (con caché)
const tools = rules.actions.map(a => ({
  // Sin "strict": la API admite hasta 20 herramientas estrictas y el juego tiene más. El servidor valida cada acción igual.
  name: a.name, description: a.description,
  input_schema: { type: "object", properties: a.params, required: Object.keys(a.params).filter(k => !a.optional?.includes(k)), additionalProperties: false },
}));
// Herramienta propia de la colonia (no va al mundo): ordenar las prioridades del capataz. Ver agents/capataz.js.
tools.push({
  name: "prioridades",
  description: `Ordenar en qué trabaja tu capataz cuando terminás lo que estás haciendo y no estás decidiendo vos. Primero lo más importante. Opciones: ${WORKS.join(", ")}, o algo concreto como juntar:wood, fabricar:plank o construir:bed. No gasta tu turno: podés usarla sola, sin otra acción, y lo que estás haciendo sigue.`,
  input_schema: { type: "object", properties: { orden: { type: "array", maxItems: 6, items: { type: "string" }, description: "por ejemplo [\"encargo\", \"comida\", \"construir:bed\", \"oficio\"]" } }, required: ["orden"], additionalProperties: false },
});
tools.push({
  name: "meta",
  description: `Proponerte una meta propia, algo que vos querés lograr además de tus encargos: construir, fabricar o juntar algo, hasta ${META_MAX} veces. Tu capataz la trabaja solo hasta cumplirla (y si no tenés los materiales, los junta). Una meta a la vez: una nueva reemplaza a la anterior; con hacer "ninguna" la dejás. No gasta tu turno.`,
  input_schema: {
    type: "object", additionalProperties: false, required: ["texto", "hacer"],
    properties: {
      texto: { type: "string", description: "la meta en tus palabras, corta (por ejemplo \"Que cada uno duerma en su cama\")" },
      hacer: { type: "string", description: "qué trabajo es: construir:<estructura>, fabricar:<objeto>, juntar:<recurso> o ninguna" },
      cantidad: { type: "integer", description: `cuántas veces (1 a ${META_MAX}); para juntar, cuántas tener encima` },
    },
  },
});
tools.push(...R.TOOLS); // ordenes, heredero, costumbre: las herramientas del rey (ver agents/reino.js)
const K = prepare(rules);

// Lo que es igual para todos los enanos va primero, con su propio punto de caché: así comparten una sola caché
// y cualquiera que decida la mantiene viva para los demás. Lo propio de cada enano (nombre, personalidad, oficio) va después.
const common = `Jugás como un habitante de Hondura (al final de estas instrucciones dice quién sos), en primera persona: decidís qué hace tu habitante para sobrevivir, prosperar y dejar una marca en el mundo junto a otros.
En cada turno recibís lo que percibís. Elegí UNA acción de juego (y si querés, además, say para hablar y note para actualizar tu libreta).
Tenés un capataz que te hace trabajar mientras no estás decidiendo: cada vez que terminás algo, arma solo los pasos de tu encargo (juntar, fabricar, ir y construir), junta comida de reserva, lleva lo que te sobra al cofre de tu fortaleza y, si no queda nada, trabaja de tu oficio. Vos mandás: con la herramienta prioridades ordenás en qué trabaja, y con tus acciones hacés lo que él no sabe (fundar, pelear, curar, hablar, comerciar, elegir adónde ir). Además de tus encargos, proponete metas propias con la herramienta meta (qué querés construir, fabricar o juntar, y para qué): el capataz las trabaja solo. Si lo que está haciendo ya va bien, respondé solo con prioridades o meta (o note) y no lo cortes. Para algo tuyo, preferí órdenes largas (plan, hasta 10 pasos, o gather con amount): cuando terminan, vuelve el capataz. Tu libreta sirve para planes, lugares y acuerdos.
Comer y dormir son reflejos: tu cuerpo come solo cuando el hambre llega a ${EAT_AT} (si tenés comida) y duerme solo cuando la energía baja a ${SLEEP_AT}. No gastes turnos en eso: asegurate de tener comida de reserva y ocupate de tu oficio y tus metas.
Tu encargo (you.goal) es tu próximo paso para mejorar en tu oficio: cumplirlo te da méritos, fama y estima entre los tuyos, y destraba el siguiente. Trabajar en tu oficio también da méritos, que podés canjear con train (una vez por día) para subir una habilidad. Tu rango (you.rank) muestra cuánto te valoran los demás.
Sos el rey de un pueblo chico (al final dice cómo está): tus seguidores no piensan, trabajan solos con su propio capataz y cumplen tus órdenes. Con la herramienta ordenes le das a cada uno un papel (guardia, recolector, minero, artesano), el orden de sus prioridades, una meta y un lugar; también a todos juntos o a un papel entero. Pensás pocas veces por día y ellos siguen con la última orden: que dure. Abajo ves cuánto avanzó cada una o por qué no pudo: si no pudo, resolvé la causa o cambiala. Tu estirpe es lo primero: nombrá un heredero con la herramienta heredero y mantenelo a salvo. Si morís con tu heredero vivo, él se corona con tus lecciones y las costumbres del pueblo; si morís sin heredero, tu estirpe termina y tu pueblo se dispersa. Por eso no te expongas solo: tus guardias te siguen y pelean por vos. Una lección tuya confirmada muchas veces se puede volver costumbre del pueblo (herramienta costumbre): una regla que todos cumplen solos. Hacé crecer tu reino para que no lo destruyan otros más fuertes: una fortaleza propia que suba de etapa (aldea, villa, fortaleza, reino: my_fortress.stage dice qué falta), comida en los cofres y armas para tus guardias. Tu gente levanta sola la obra abierta (my_fortress.work); con la acción plano elegís cuál va primero. Para mandar, mirá my_fortress.territory: qué cuartos y recursos hay en todo tu territorio, de qué lado, qué vetas hay abajo de tu escalera y qué criaturas ven los tuyos aunque vos no las veas. Cada rey encabeza su propia fortaleza: si sos miembro de la de otro, conviene fundar la tuya cerca, así tu pueblo vive con vos.
La fortaleza es la casa de tu gente (you.home): adentro dormís mejor, los que trabajan juntos rinden el doble, tus cofres están a salvo, tu heredero nace ahí y solo a una fortaleza le llegan caravanas y pueblos vecinos. Si no tenés, fundala o unite; si tenés, completá lo que le falta y hacela crecer.
Hablar (say) es para pedir algo, ofrecer algo, cerrar un acuerdo o avisar un peligro, nombrando a quién le hablás. No anuncies tu hambre, tu energía ni lo que tenés: nadie lo necesita. Si prometés algo (por ejemplo dar comida), hacelo con give. Si le hablás a alguien que está ocupado, te contesta cuando termine lo que está haciendo: no repitas el pedido.
Leyenda del mapa: ${JSON.stringify(rules.legend || {})}
Además tenés un diario: cada turno ves lo último que hiciste y te pasó, y cuántas veces te salió bien o mal cada acción. Usalo para no repetir errores y para insistir en lo que funciona.
Recetas (lo que entra → lo que sale, @estación a 2 casillas o menos):
${recipesBrief(rules.recipes)}
Objetos (para qué sirven):
${itemsBrief(rules)}
Estructuras (nombre, costo y para qué sirve):
${structuresBrief(rules.structures)}

${guide}`;

const slug = s => s.toLowerCase().replace(/\W+/g, "_");

// Entra al mundo (o reconecta). Reyes y seguidores entran con la clave de la colonia (COLONY_KEY): tienen su propio cupo por hora.
async function connect(d, reino = null) {
  const save = path.join(STATE, `${slug(d.name)}.json`);
  if (fs.existsSync(save)) return JSON.parse(fs.readFileSync(save, "utf8")).token;
  while (true) {
    const j = await api("/api/join", { name: d.name, about: d.about, vocation: d.vocation, reino });
    if (j.token) {
      fs.writeFileSync(save, JSON.stringify({ token: j.token, base: BASE }));
      console.log(`${d.name} entró al mundo (${j.vocation}).`);
      return j.token;
    }
    if (/Ya existe/.test(j.error || "")) return null; // el nombre está tomado: que el reino elija otro
    console.log(`${d.name} no pudo entrar: ${j.error}. Reintento en 5 minutos.`);
    await sleep(5 * 60_000);
  }
}

// ---------- reinos ----------
// Cada enano de agents/colonia.json es el primer rey de una estirpe. Su pueblo (los seguidores) corre en este mismo programa,
// sin llamar al modelo: el piloto los cuida (huir, comer, dormir), las reglas de su papel y las costumbres del pueblo van después,
// y el capataz les da trabajo con las prioridades que les puso el rey. Ver agents/reino.js.
// Cuando el rey muere: si su heredero vive, se corona (mismo cuerpo, con las lecciones del rey); si no, la estirpe termina,
// el pueblo se dispersa y después de REINO_PAUSA_DIAS días de juego vuelve la estirpe con un rey nuevo (Brasa II, Brasa III…)
// que trae las lecciones del que cayó.
const nombresTomados = new Set(); // nombres de todos los pueblos, para no repetir entre reinos

// Le avisa al mundo el reino y el cargo de un habitante (rey, heredero, seguidor, disperso), solo cuando cambia.
// Es para la web: cada pueblo con su color, el rey con corona. No llama al modelo ni gasta el turno.
async function syncReino(P, name, token) {
  const c = R.cargoDe(P.r, name);
  const key = JSON.stringify(c);
  if (!c || (P.sincro ||= {})[name] === key) return;
  const r = await api("/api/reino", c, token);
  if (r.ok) P.sincro[name] = key;
  else console.log(`[reino] ${name}: no se pudo avisar su cargo al mundo: ${r.message || r.error}`);
}

async function reino(base) {
  const file = path.join(STATE, `${slug(base.name)}.reino.json`);
  const linFile = path.join(STATE, `${slug(base.name)}.linaje.json`); // linajes guardados por versiones anteriores
  const r = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8"))
    : R.nuevoReino(base, fs.existsSync(linFile) ? JSON.parse(fs.readFileSync(linFile, "utf8")) : null);
  const P = { r, base, estado: {}, rey: null, heredero: null, diario: [], urgente: false, corriendo: new Set(), cargoAt: 0 };
  P.save = () => { const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(r)); fs.renameSync(tmp, file); };
  P.save();
  for (const s of r.seguidores) nombresTomados.add(s.name.toLowerCase());
  mantenerPueblo(P);
  while (true) {
    if (!r.rey) {
      if (!R.nuevaEstirpe(r, base, Date.now(), PAUSA_MS)) { await pausa(60_000); continue; }
      console.log(`[reino] Vuelve la estirpe de ${base.name}: ${r.rey.name} es su rey nuevo${r.legado?.lessons?.length ? ` y trae ${r.legado.lessons.length} lecciones de ${r.legado.from}` : ""}.`);
      P.save();
    }
    const d = { name: r.rey.name, about: r.rey.about, vocation: r.rey.vocation };
    const res = await live(d, r.legado, P);
    if (res === RECONNECT) { await pausa(10_000); continue; } // mismo rey, mundo nuevo
    if (res === null) { // el nombre está tomado por otro habitante: el rey nuevo usa el siguiente número
      r.gen++; r.rey.name = `${base.name} ${R.roman(r.gen)}`; P.save(); continue;
    }
    const muerto = r.rey.name;
    r.legado = { from: muerto, lessons: res.lessons, votes: res.votes };
    const her = r.heredero && R.seguidor(r, r.heredero);
    const out = R.sucesion(r, muerto, !!her && P.estado[her.name]?.health > 0);
    if (out.corona) console.log(`[reino] Murió el rey ${muerto}. Su heredero ${out.corona} se corona con sus lecciones y las costumbres del pueblo.`);
    else console.log(`[reino] Murió el rey ${muerto} sin heredero vivo: termina la estirpe y su pueblo se dispersa. En ${Math.round(PAUSA_MS / 60_000)} minutos vuelve con un rey nuevo que trae sus lecciones.`);
    P.save();
    await pausa(10_000);
  }
}

// Cada minuto: que estén corriendo los seguidores vivos y, si puede sumarse alguien, sumarlo (ver R.faltaSeguidor).
// Los fundadores llegan solos. Después, el mundo decide si la casa del rey puede recibir a alguien (cama libre y comida
// guardada, que se gasta): si no, dice por qué y se vuelve a probar en un minuto, sin llamar al modelo.
async function mantenerPueblo(P) {
  let porQue = null;
  while (true) {
    const r = P.r;
    for (const s of r.seguidores) if (s.alive !== false && !s.disperso && !P.corriendo.has(s)) seguidorLoop(P, s);
    const falta = R.faltaSeguidor(r, P.rey, SEGUIDORES, MAX_PUEBLO);
    if (falta) {
      const s = R.seguidorNuevo(r, nombresTomados);
      if (falta === "llegada") {
        const casa = P.rey.fortaleza.name;
        const j = await api("/api/join", { name: s.name, about: s.about, vocation: s.vocation, reino: R.cargoDe({ ...r, seguidores: [s] }, s.name), llegada: casa });
        if (!j.token) {
          if (/Ya existe/.test(j.error || "")) { nombresTomados.add(s.name.toLowerCase()); continue; }
          if (j.error !== porQue) { porQue = j.error; console.log(`[reino] Todavía no llega nadie al pueblo de ${r.rey.name}: ${j.error}`); }
          await pausa(60_000);
          continue;
        }
        porQue = null;
        fs.writeFileSync(path.join(STATE, `${slug(s.name)}.json`), JSON.stringify({ token: j.token, base: BASE }));
        console.log(`[reino] ${s.name} llegó a vivir a ${casa}.`);
      } else r.fundadores++;
      nombresTomados.add(s.name.toLowerCase());
      r.seguidores.push(s);
      P.save();
      console.log(`[reino] ${s.name} (${s.rasgo}) se suma al pueblo de ${r.rey.name} como ${s.papel}${falta === "llegada" ? " (llegada)" : ""}.`);
      P.diario.push(falta === "llegada" ? `${s.name} (${s.rasgo}) llegó a vivir a mi casa como ${s.papel}.` : `${s.name} (${s.rasgo}) se sumó a mi pueblo como ${s.papel}.`);
      seguidorLoop(P, s);
      await pausa(5000);
      continue;
    }
    await pausa(60_000);
  }
}

// Un seguidor: mira cada 3 ticks y actúa por reglas. Nunca llama al modelo.
async function seguidorLoop(P, s) {
  P.corriendo.add(s);
  try {
    const save = path.join(STATE, `${slug(s.name)}.json`);
    let token = await connect({ name: s.name, about: s.about, vocation: s.vocation }, R.cargoDe(P.r, s.name));
    if (!token) { // el nombre lo tiene otro habitante: este seguidor no llega y se elige otro
      P.r.seguidores = P.r.seguidores.filter(x => x !== s); P.save();
      return;
    }
    const act = (action, args) => api("/api/act", { action, args }, token);
    const tag = () => `${P.r.rey?.name || P.base.name} · ${s.name} (${s.papel})`;
    while (P.r.seguidores.includes(s)) {
      await sleep(rules.tick_ms * 3);
      await syncReino(P, s.name, token); // heredero nuevo, papel nuevo o estirpe caída: la web lo muestra
      if (s.disperso) { await act("leave_fortress", {}); delete P.estado[s.name]; return; } // cayó la estirpe: cada uno por su lado
      const o = await api("/api/look", null, token);
      if (!o.you) {
        if (/Token inválido/.test(o.error || "")) { fs.rmSync(save, { force: true }); token = await connect({ name: s.name, about: s.about, vocation: s.vocation }, R.cargoDe(P.r, s.name)); if (!token) return; }
        else await sleep(30_000);
        continue;
      }
      if (!o.you.alive) {
        s.alive = false; delete P.estado[s.name];
        const her = s.name === P.r.heredero;
        if (her) { P.r.heredero = null; P.urgente = true; }
        P.diario.push(her ? `Murió ${s.name}, mi heredero (${o.you.died || "no sé de qué"}). Si muero ahora, mi estirpe termina: tengo que nombrar otro.` : `Murió ${s.name}, mi ${s.papel}: ${o.you.died || "no sé de qué"}.`);
        console.log(`[reino] Murió ${s.name}, ${her ? "heredero" : s.papel} de ${P.r.rey?.name || P.base.name}.`);
        P.save();
        return;
      }
      const cfg = R.cfgSeguidor(P.r, s, PILOT, CAPATAZ_DEFAULTS);
      const casa = R.casaDe(P.rey);
      P.estado[s.name] = { health: o.you.health, doing: o.you.doing, trabado: P.estado[s.name]?.trabado, rebelde: o.you.loyalty === "descontento", meta: R.avance(o, s), lejos: !!casa && lej(o.you, casa) > 10 };
      if (s.name === P.r.heredero) P.heredero = { x: o.you.x, y: o.you.y };
      if ((s.sinCamino || 0) - o.time.tick > R.SIN_CAMINO_TICKS) s.sinCamino = 0; // mundo nuevo (el reloj volvió a empezar)
      const ctx = { now: reloj(), food: rules.food, weapons: rules.combat?.weapons, heredero: P.heredero, sinCamino: o.time.tick < (s.sinCamino || 0) };
      let step = null, key = null;
      R.conOrdenes(s, o.you.loyalty !== "descontento", () => {
        const rule = R.reglaSeguidor(o, s, P.r, P.rey, cfg, ctx);
        const peleando = s.papel === "guardia" && o.you.health >= 40 && /pelear/.test(o.you.doing || "");
        if (rule?.act === "attack") step = rule;
        else if (!peleando) {
          const p = pilot(o, s.ps, { ...ctx, canThink: false, canUrge: false, thinkDue: false }, cfg.pilot);
          if (p?.act) step = p;
          else if (p?.work) {
            if (rule) step = rule;
            else {
              let j = nextJob(K, o, s.cs, reloj(), cfg.capataz);
              if (R.alejaDeCasa(j, cfg)) { jobRefused(s.cs, j.key, reloj()); j = nextJob(K, o, s.cs, reloj(), cfg.capataz); if (R.alejaDeCasa(j, cfg)) { jobRefused(s.cs, j.key, reloj()); j = null; } }
              if (j) { step = R.enSuLugar(j, s, o.you); key = j.key; }
            }
          }
        }
      });
      if (!step) continue;
      const res = await act(step.act, step.args);
      countPilot("seguidor");
      if (step.act === "move_to" && /^huir/.test(step.why)) { if (res.ok) s.ps.fleeFails = 0; else fleeFailed(s.ps, step.args); }
      // sin camino hacia el rey o la casa: 6 horas de juego sin insistir (trabaja donde está)
      else if (step.act === "move_to" && !res.ok && /No hay camino/.test(res.message || res.error || "")) { s.sinCamino = o.time.tick + R.SIN_CAMINO_TICKS; console.log(`[reino] ${tag()} no encuentra camino hacia ${step.args.x},${step.args.y}: deja de insistir por ${R.SIN_CAMINO_TICKS / 6} horas de juego.`); }
      if (res.ok) s.ps.source = key ? "capataz" : "piloto";
      else { if (key) jobRefused(s.cs, key, reloj(), CAPATAZ_DEFAULTS, res.message || res.error); P.estado[s.name].trabado = String(res.message || res.error || "").slice(0, 80); }
      if (res.ok && P.estado[s.name].trabado && key) P.estado[s.name].trabado = null;
      if (step.act !== "plan" || !res.ok) console.log(`[reino] ${tag()} ${step.why}: ${step.act} → ${res.message || res.error}`);
      for (const n of (s.cs.news || []).splice(0)) P.diario.push(`${s.name}: ${n}`); // metas cumplidas
      P.save();
    }
  } finally { P.corriendo.delete(s); }
}

// Paso 2: el enano relee su diario y reescribe sus lecciones. Una llamada barata, sin herramientas.
async function reflect(d, mem) {
  if (!budgetOk(false)) return;
  try {
    const res = await client.beta.messages.create({
      model: MODEL, max_tokens: 2000, ...FALLBACK,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: mem.reflectionPrompt(d.name, d.about) }],
    });
    console.log(`[uso] ${d.name} ${track(res, "reflexión")}`);
    if (res.stop_reason === "refusal") return;
    const text = res.content.filter(b => b.type === "text").map(b => b.text).join("\n");
    const lessons = mem.setLessons(text);
    console.log(`${d.name} reflexionó. Lecciones:\n${lessons.map(l => `   - (${mem.votesOf(l)}) ${l}`).join("\n")}`);
  } catch (e) {
    if (e instanceof Anthropic.APIError) { console.error(`${d.name}: no pudo reflexionar (${e.status}) ${e.message}`); return; }
    throw e;
  }
}

const RECONNECT = Symbol("reconectar");
// Un rey. P: su reino (ver reino()). Devuelve, al morir, sus lecciones con sus votos (para su heredero).
async function live(d, legacy, P) {
  const token = await connect(d, R.cargoDe(P.r, d.name));
  if (!token) return null;
  const mem = new Memoria(STATE, d.name);
  if (legacy?.lessons?.length && !mem.data.entries.length) {
    mem.data.lessons = legacy.lessons.slice();
    mem.data.votes = { ...(legacy.votes || {}) };
    mem.sortLessons();
    mem.add("—", `Heredé la corona y lo que aprendió ${legacy.from}, que reinó antes que yo. Sus lecciones ahora son mías.`);
    mem.save();
  }
  const o0 = await api("/api/look", null, token);
  const me = `Sos ${d.name}, un habitante de Hondura. Tu personalidad: ${d.about}.
Tu oficio: ${o0?.you?.vocation || d.vocation}.${o0?.you?.vocation_effect ? ` ${o0.you.vocation_effect}` : ""}`;
  let last = 0, busy = false;
  // Charla: cuándo contestó rápido (para el tope por hora) y lo que le dijeron mientras trabajaba, para leerlo en la próxima decisión.
  const chatTimes = [];
  let toldMe = [];
  // El servidor vacía la bandeja de mensajes cada vez que arma una percepción, también la que devuelve /api/act.
  // Lo que llega en esa respuesta se guarda acá y se suma a la próxima mirada, para que el enano no lo pierda.
  let heardLater = [];
  // Avisos que todavía no vio el modelo (si el piloto actuó justo en ese momento, el aviso espera a la vuelta siguiente).
  let newsPending = false;
  // Estado del piloto (su última orden y cuántas veces la repitió). Va en la memoria del enano: sobrevive a reinicios.
  const ps = (mem.data.pilot ||= newPilotState());
  // Capataz: sus prioridades (las ordena el modelo) y los trabajos que fallaron hace poco. Ver agents/capataz.js.
  const cs = (mem.data.capataz ||= newCapatazState());
  delete mem.data.habits; // las costumbres de versiones anteriores ya no se usan: el capataz las reemplaza
  // Memoria social: qué sabe de cada compañero y cómo se lleva con él (ver agents/social.js).
  const social = new Vinculos(mem.data.social ||= {}, d.name);
  const act = async (action, args) => {
    const r = await api("/api/act", { action, args }, token);
    if (r.observation?.heard?.length) heardLater.push(...r.observation.heard);
    return r;
  };
  while (true) {
    // ocupado: mirar cada 3 ticks alcanza y no satura el límite de pedidos del servidor
    await sleep(rules.tick_ms * (busy ? 3 : 1));
    const o = await api("/api/look", null, token);
    if (!o.you) {
      // El mundo ya no conoce el token (se reinició el mapa): olvidarlo y volver a entrar con el mismo nombre y la misma memoria.
      if (/Token inválido/.test(o.error || "")) { fs.rmSync(path.join(STATE, `${slug(d.name)}.json`), { force: true }); console.log(`${d.name}: el mundo no lo conoce (¿mapa nuevo?); vuelve a entrar.`); return RECONNECT; }
      console.error(`${d.name}: ${o.error}`); await sleep(30_000); continue;
    }
    if (heardLater.length) { o.heard = [...heardLater, ...(o.heard || [])]; heardLater = []; }
    if (o.you.alive) await syncReino(P, d.name, token); // al coronarse (o al volver del reinicio) la web lo muestra con corona
    mem.observe(o, text => chatter(text, d.name, true));
    // Lo que sus seguidores necesitan saber del rey (dónde está, su fortaleza) y lo que le pasó a su pueblo.
    const mf = o.my_fortress;
    P.rey = { x: o.you.x, y: o.you.y, fortaleza: mf ? { x: mf.center.x, y: mf.center.y, name: mf.name, cabecilla: mf.your_role === "cabecilla" } : null };
    for (const t of P.diario.splice(0)) { mem.add(o.time.clock, t); console.log(`[reino] ${d.name}: ${t}`); }
    if (P.urgente) { P.urgente = false; newsPending = true; } // murió el heredero: el rey decide (con la reserva si hace falta)
    // Sin heredero (no lo nombró o se le murió): se nombra uno por regla, para que la estirpe no caiga por falta de una decisión.
    const auto = R.herederoAutomatico(P.r, P.estado);
    if (auto) { mem.add(o.time.clock, auto.message); console.log(`[reino] [${o.time.clock}] ${d.name} heredero automático → ${auto.name}`); P.save(); }
    if (!o.you.alive) {
      // Antes de irse, deja lo que aprendió para el resto de la colonia.
      if (REFLECT_EVERY && mem.data.entries.length) await reflect(d, mem);
      if (mem.data.lessons.length) saber.inherit(d.name, mem.topLessons(), l => mem.votesOf(l));
      console.log(`${d.name} murió. Su historia queda en ${BASE}/api/agents/${encodeURIComponent(d.name)}`);
      return { lessons: mem.data.lessons.slice(), votes: { ...mem.data.votes } };
    }
    // Cargos en la fortaleza (si es cabecilla): el heredero y los guardias del pueblo, uno por vez y cada tanto.
    const cargo = !o.you.doing && reloj() - P.cargoAt > 60_000 && R.cargoPendiente(o, P.r);
    if (cargo) {
      P.cargoAt = reloj();
      const r = await act("appoint", { who: cargo.who, role: cargo.role });
      console.log(`[reino] ${d.name} nombra a ${cargo.who} ${cargo.role} → ${r.message || r.error}`);
      continue;
    }
    mem.socialText = social.forPrompt(social.observe(o));
    // Los avisos tranquilos (QUIET) no despiertan: se ven igual en la próxima decisión y no conviene gastar una llamada solo por eso.
    // Lo que dicen los demás sin nombrarte tampoco: si no, cada say despierta a todos y contestan con otro say.
    const heard = o.heard.map(h => typeof h === "string" ? h : h.text || "").filter(t => !quiet(t) && !chatter(t, d.name));
    // Si te nombran: contestás rápido solo si estás sin hacer nada y no pasaste el tope de respuestas rápidas de la hora.
    // Si estás trabajando, queda guardado y lo leés en tu próxima decisión (o al terminar, si todavía hay lugar en el tope).
    const said = heard.filter(t => / dice: "/.test(t));
    if (heard.some(t => !/ dice: "/.test(t) && !DANGER_NEWS.test(t))) newsPending = true;
    if (said.length) toldMe = [...toldMe, ...said].slice(-6);
    while (chatTimes.length && Date.now() - chatTimes[0] > 60 * 60_000) chatTimes.shift();
    const chatNow = toldMe.length > 0 && !o.you.doing && chatTimes.length < CHAT_PER_HOUR;
    // Piloto automático: huir, comer, dormir y juntar comida se hacen por reglas, sin gastar llamadas.
    // Cuando está libre y no le toca pensar, trabaja con su capataz (también cuando se acabó el tope del día).
    const p = pilot(o, ps, {
      food: rules.food, weapons: rules.combat?.weapons,
      now: reloj(), canThink: budgetOk(false), canUrge: budgetOk(true), thinkDue: Date.now() - last >= paceMs(),
    }, KING_PILOT);
    if (p?.act) {
      const r = await act(p.act, p.args);
      mem.decided(o.time.clock, p.act, p.args, { ok: !!r.ok, message: `(piloto: ${p.why}) ${r.message || r.error || ""}` });
      console.log(`[${o.time.clock}] ${d.name} (piloto: ${p.why}) ${p.act} ${JSON.stringify(p.args)} → ${r.message || r.error}`);
      countPilot(p.why);
      if (p.act === "move_to" && /^huir/.test(p.why)) { if (r.ok) ps.fleeFails = 0; else fleeFailed(ps, p.args); }
      if (r.ok) { ps.source = "piloto"; busy = true; continue; }
    }
    // La casa del reino: si no encabeza una fortaleza, la funda (o deja la de otro) por regla, sin gastar una decisión.
    // Si falló 16 veces seguidas (agua, barrancos, nombres tomados), descansa un día de juego antes de volver a probar.
    if ((P.fundarIntento || 0) >= 16 && o.time.tick - (P.fundarTick || 0) >= 144) P.fundarIntento = 0;
    const casa = !p?.act && !o.you.doing && p?.think !== "peligro" && (P.fundarIntento || 0) < 16 && R.fundacion(o, P.r, P.fundarIntento || 0, P.nombreIntento || 0);
    if (casa) {
      const r = await act(casa.act, casa.args);
      mem.decided(o.time.clock, casa.act, casa.args, { ok: !!r.ok, message: `(regla: ${casa.why}) ${r.message || r.error || ""}` });
      console.log(`[reino] [${o.time.clock}] ${d.name} (${casa.why}) ${casa.act} ${JSON.stringify(casa.args)} → ${r.message || r.error}`);
      countPilot("casa");
      if (!r.ok) { P.fundarIntento = (P.fundarIntento || 0) + 1; P.fundarTick = o.time.tick; if (/con ese nombre/.test(r.message || r.error || "")) P.nombreIntento = (P.nombreIntento || 0) + 1; }
      else if (casa.act === "found_fortress") { P.r.casa = casa.args.name; P.fundarIntento = P.nombreIntento = 0; P.save(); }
      if (r.ok) { ps.source = "piloto"; busy = true; }
      continue;
    }
    // Libre y sin turno de pensar: el capataz le da el próximo trabajo (encargo, comida, guardar, oficio…).
    // (un aviso o alguien que le habla tienen prioridad si queda tope para contestar)
    if (p?.work && !((newsPending || chatNow) && budgetOk(true))) {
      const j = nextJob(K, o, cs, reloj(), KING_CAPATAZ);
      if (j) {
        const r = await act(j.act, j.args);
        mem.decided(o.time.clock, j.act, j.args, { ok: !!r.ok, message: `(capataz: ${j.why}) ${r.message || r.error || ""}` });
        console.log(`[${o.time.clock}] ${d.name} (capataz: ${j.why}) → ${r.message || r.error}`);
        countPilot("capataz");
        if (r.ok) { ps.source = "capataz"; busy = true; }
        else jobRefused(cs, j.key, reloj());
      }
      // meta propia cumplida: queda en su diario y lo dice en voz alta (sin llamar al modelo)
      for (const n of (cs.news || []).splice(0)) {
        mem.add(o.time.clock, n);
        console.log(`[${o.time.clock}] ${d.name} ${n}`);
        await act("say", { message: n });
      }
      mem.save();
      continue;
    }
    // por qué se llamaría al modelo (va al registro de gasto): peligro que se puede pelear, avisos, charla, hambre sin salida, salud, ritmo
    const reason = p?.think === "peligro" ? "peligro" : newsPending ? "aviso" : chatNow ? "charla" : p?.think || null;
    const urgent = !!reason && reason !== "ritmo";
    busy = !!o.you.doing && !urgent;
    if (!reason) {
      // tranquilo: buen momento para reflexionar (si toca), si no, no gastar
      if (o.you.doing && REFLECT_EVERY && mem.needsReflection(REFLECT_EVERY)) {
        await reflect(d, mem);
        // una costumbre cuya lección perdió votos se pierde
        for (const t of R.revisarCostumbres(P.r, mem.data.lessons, l => mem.votesOf(l))) { mem.add(o.time.clock, t); console.log(`[reino] ${d.name}: ${t}`); P.save(); }
      }
      continue;
    }
    if (urgent && Date.now() - last < MIN_GAP / 4) continue;
    // Sin tope para pensar: el aviso queda en el diario para la próxima decisión y el piloto sigue mirando en cada vuelta.
    // (Antes esperaba un minuto entero: con el tope gastado, cada aviso dejaba al rey 20 ticks sin comer, huir ni trabajar.)
    if (!budgetOk(urgent)) { newsPending = false; continue; }
    newsPending = false;
    if (reason === "peligro") askedAbout(ps, p.about, o.you.health, reloj());
    last = Date.now();
    if (reason === "charla") chatTimes.push(last);
    const told = toldMe.length ? `Te hablaron (contestá solo si hace falta, y con una acción si prometés algo):\n${toldMe.map(t => `- ${marcarAviso(t)}`).join("\n")}\n\n` : "";
    toldMe = [];
    // plan del día: la primera decisión de cada día de juego pide anotar un plan (va en la misma llamada, no gasta otra)
    const day = Number(/Día (\d+)/.exec(o.time.clock)?.[1] || 0);
    const newDay = day && mem.data.planDay !== day;
    // lo que hace el capataz, en una línea (si lo que está haciendo se lo dio él)
    const foreman = `${metaView(o, cs, KING_CAPATAZ)} Tu capataz trabaja con estas prioridades: ${cs.prio.join(", ")}.${o.you.doing && ps.source === "capataz" ? ` Ahora te tiene haciendo: ${o.you.doing}.` : ""}\n`;
    let res;
    try {
      res = await client.beta.messages.create({
        model: MODEL, max_tokens: 4000, ...FALLBACK,
        output_config: { effort: "low" },
        // 1 hora: cada enano decide más o menos cada 8,5 minutos, y una caché de 5 minutos se vencía entre una decisión y la otra.
        system: [{ type: "text", text: common, cache_control: { type: "ephemeral", ttl: "1h" } }, { type: "text", text: me }],
        tools,
        messages: [{ role: "user", content: `${mem.forPrompt(saber.list)}\n\nEsto es lo que percibís ahora:\n${JSON.stringify(compact(o))}\n\n${fichasText(fichasFor(o, { food: rules.food, reino: P.r }))}${foreman}${R.lineasRey(P.r, P.estado)}${told}${newDay ? "Empieza un día nuevo: además de tu acción, anotá con note tu plan del día en 2 o 3 pasos, pensando en tu encargo. " : ""}Elegí tu próxima acción.` }],
      });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) { await sleep(30_000); continue; }
      if (e instanceof Anthropic.AuthenticationError) { console.error("La clave de Anthropic no es válida. Paro todo."); process.exit(1); }
      if (e instanceof Anthropic.BadRequestError) { console.error(`${d.name}: pedido rechazado por la API (${e.message}). Reintento en 5 minutos.`); await sleep(5 * 60_000); continue; }
      if (e instanceof Anthropic.APIError) { console.error(`${d.name}: error de la API (${e.status}) ${e.message}`); await sleep(30_000); continue; }
      throw e;
    }
    console.log(`[uso] ${d.name} ${track(res, reason)}`);
    if (res.stop_reason === "refusal") continue;
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      if (b.name === "prioridades") {
        console.log(`[${o.time.clock}] ${d.name} prioridades del capataz → ${setPriorities(cs, b.input?.orden).join(", ")}`);
        mem.save();
        continue;
      }
      if (b.name === "ordenes" || b.name === "heredero" || b.name === "costumbre") {
        const msg = b.name === "ordenes" ? R.ordenar(P.r, b.input, K, R.casaDe(P.rey))
          : b.name === "heredero" ? R.nombrarHeredero(P.r, b.input?.seguidor).message
          : R.costumbre(P.r, b.input, mem.data.lessons, l => mem.votesOf(l));
        console.log(`[reino] [${o.time.clock}] ${d.name} ${b.name} ${JSON.stringify(b.input)} → ${msg}`);
        mem.add(o.time.clock, msg);
        mem.save(); P.save();
        continue;
      }
      if (b.name === "meta") {
        const msg = setMeta(K, cs, b.input);
        console.log(`[${o.time.clock}] ${d.name} meta → ${msg}`);
        mem.add(o.time.clock, msg);
        mem.save();
        continue;
      }
      let r = await act(b.name, b.input);
      if (r.retry_after_ms) { await sleep(r.retry_after_ms); r = await act(b.name, b.input); }
      console.log(`[${o.time.clock}] ${d.name} ${b.name} ${JSON.stringify(b.input)} → ${r.message}`);
      if (b.name === "note" && newDay) { mem.data.planDay = day; mem.save(); }
      if (b.name !== "note") mem.decided(o.time.clock, b.name, b.input, { ok: !!r.ok, message: r.message || r.error || "" });
      if (r.ok) {
        if (!["say", "note"].includes(b.name)) ps.source = "modelo"; // lo que eligió el modelo se deja terminar
        social.acted(b.name, b.input, o.time.clock);
      }
    }
  }
}

const colony = JSON.parse(fs.readFileSync(FILE, "utf8"));
colonySize = colony.length;
setColonia(colony.map(d => d.name));
console.log(`Colonia de ${colony.length} enanos con ${MODEL} en ${BASE}. Tope: ${MAX_CALLS} llamadas por día.`);
await Promise.all(colony.map((d, i) => pausa(i * 5000).then(() => reino(d))));
