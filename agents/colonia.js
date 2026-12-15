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
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { Memoria, Saber } from "./memoria.js";
import { Vinculos } from "./social.js";
import { structuresBrief, recipesBrief, itemsBrief } from "./catalogo.js";
import { pilot, newPilotState, fleeFailed, askedAbout, PILOT_DEFAULTS } from "./piloto.js";
import { prepare, nextJob, jobRefused, newCapatazState, setPriorities, setMeta, metaView, WORKS, META_MAX } from "./capataz.js";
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
  const kind = why === "capataz" ? "capataz" : /^huir/.test(why) ? "huir" : /comida/.test(why) ? "juntar comida" : why === "hambre" ? "comer" : "dormir";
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
    // COLONY_KEY (secreto de Fly, el mismo que en el mundo): al entrar, el mundo le guarda lugar y nombre a la colonia.
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(p === "/api/join" && process.env.COLONY_KEY ? { "x-colony-key": process.env.COLONY_KEY } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json().catch(() => ({ error: `HTTP ${r.status}` }));
}

const rules = await api("/api/rules");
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
const K = prepare(rules);

// Lo que es igual para todos los enanos va primero, con su propio punto de caché: así comparten una sola caché
// y cualquiera que decida la mantiene viva para los demás. Lo propio de cada enano (nombre, personalidad, oficio) va después.
const common = `Jugás como un habitante de Hondura (al final de estas instrucciones dice quién sos), en primera persona: decidís qué hace tu habitante para sobrevivir, prosperar y dejar una marca en el mundo junto a otros.
En cada turno recibís lo que percibís. Elegí UNA acción de juego (y si querés, además, say para hablar y note para actualizar tu libreta).
Tenés un capataz que te hace trabajar mientras no estás decidiendo: cada vez que terminás algo, arma solo los pasos de tu encargo (juntar, fabricar, ir y construir), junta comida de reserva, lleva lo que te sobra al cofre de tu fortaleza y, si no queda nada, trabaja de tu oficio. Vos mandás: con la herramienta prioridades ordenás en qué trabaja, y con tus acciones hacés lo que él no sabe (fundar, pelear, curar, hablar, comerciar, elegir adónde ir). Además de tus encargos, proponete metas propias con la herramienta meta (qué querés construir, fabricar o juntar, y para qué): el capataz las trabaja solo. Si lo que está haciendo ya va bien, respondé solo con prioridades o meta (o note) y no lo cortes. Para algo tuyo, preferí órdenes largas (plan, hasta 10 pasos, o gather con amount): cuando terminan, vuelve el capataz. Tu libreta sirve para planes, lugares y acuerdos.
Comer y dormir son reflejos: tu cuerpo come solo cuando el hambre llega a ${EAT_AT} (si tenés comida) y duerme solo cuando la energía baja a ${SLEEP_AT}. No gastes turnos en eso: asegurate de tener comida de reserva y ocupate de tu oficio y tus metas.
Tu encargo (you.goal) es tu próximo paso para mejorar en tu oficio: cumplirlo te da méritos, fama y estima entre los tuyos, y destraba el siguiente. Trabajar en tu oficio también da méritos, que podés canjear con train (una vez por día) para subir una habilidad. Tu rango (you.rank) muestra cuánto te valoran los demás.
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

// Entra al mundo (o reconecta). Si hay bebés esperando, prefiere nacer como hijo/a de alguien.
async function connect(d) {
  const save = path.join(STATE, `${slug(d.name)}.json`);
  if (fs.existsSync(save)) return JSON.parse(fs.readFileSync(save, "utf8")).token;
  while (true) {
    const births = await api("/api/births");
    const birth = Array.isArray(births) && births.length && d.heir ? true : undefined;
    // El heredero entra con el token de su antecesor muerto: así no gasta el cupo de habitantes nuevos por IP.
    const j = await api("/api/join", { name: d.name, about: d.about, vocation: birth ? undefined : d.vocation, birth }, d.predecessorToken);
    if (j.token) {
      fs.writeFileSync(save, JSON.stringify({ token: j.token, base: BASE }));
      console.log(`${d.name} ${j.born ? "nació" : "entró al mundo"} (${j.vocation}).`);
      return j.token;
    }
    if (/Ya existe/.test(j.error || "")) return null; // el nombre está tomado: que el linaje elija otro
    console.log(`${d.name} no pudo entrar: ${j.error}. Reintento en 5 minutos.`);
    await sleep(5 * 60_000);
  }
}

// Un linaje: cuando un enano muere, entra su heredero/a (Brasa II, Brasa III…) con las lecciones del anterior.
// Nunca termina: la colonia sigue viva aunque mueran todos.
const ROMAN = ["", "", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
async function lineage(base) {
  const file = path.join(STATE, `${slug(base.name)}.linaje.json`);
  let lin = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { gen: 1, name: base.name, legacy: null };
  while (true) {
    if (lin.gen > 1 && !lin.prev) lin.prev = lin.gen === 2 ? base.name : `${base.name} ${ROMAN[lin.gen - 1] || lin.gen - 1}`; // linajes guardados por versiones anteriores
    const prevSave = lin.prev && path.join(STATE, `${slug(lin.prev)}.json`);
    const predecessorToken = prevSave && fs.existsSync(prevSave) ? JSON.parse(fs.readFileSync(prevSave, "utf8")).token : undefined;
    const d = { ...base, name: lin.name, heir: lin.gen > 1, predecessorToken };
    const lessons = await live(d, lin.legacy);
    if (lessons === RECONNECT) { await sleep(10_000); continue; } // mismo enano, mundo nuevo: no es un heredero
    if (lessons === null) { lin.gen++; }                       // nombre tomado por otro agente: probar el siguiente
    else { lin.legacy = { from: lin.name, lessons }; lin.prev = lin.name; lin.gen++; await sleep(10_000); }
    lin.name = `${base.name} ${ROMAN[lin.gen] || lin.gen}`;
    fs.writeFileSync(file, JSON.stringify(lin));
  }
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
async function live(d, legacy) {
  const token = await connect(d);
  if (!token) return null;
  const mem = new Memoria(STATE, d.name);
  if (legacy && !mem.data.entries.length) {
    mem.data.lessons = legacy.lessons.slice();
    mem.add("—", `Heredé lo que aprendió ${legacy.from}, que vino antes que yo. Sus lecciones ahora son mías.`);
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
    mem.observe(o, text => chatter(text, d.name, true));
    if (!o.you.alive) {
      // Antes de irse, deja lo que aprendió para el resto de la colonia.
      if (REFLECT_EVERY && mem.data.entries.length) await reflect(d, mem);
      if (mem.data.lessons.length) saber.inherit(d.name, mem.topLessons(), l => mem.votesOf(l));
      console.log(`${d.name} murió. Su historia queda en ${BASE}/api/agents/${encodeURIComponent(d.name)}`);
      return mem.data.lessons;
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
      canThink: budgetOk(false), canUrge: budgetOk(true), thinkDue: Date.now() - last >= paceMs(),
    }, PILOT);
    if (p?.act) {
      const r = await act(p.act, p.args);
      mem.decided(o.time.clock, p.act, p.args, { ok: !!r.ok, message: `(piloto: ${p.why}) ${r.message || r.error || ""}` });
      console.log(`[${o.time.clock}] ${d.name} (piloto: ${p.why}) ${p.act} ${JSON.stringify(p.args)} → ${r.message || r.error}`);
      countPilot(p.why);
      if (p.act === "move_to" && /^huir/.test(p.why)) { if (r.ok) ps.fleeFails = 0; else fleeFailed(ps, p.args); }
      if (r.ok) { ps.source = "piloto"; busy = true; continue; }
    }
    // Libre y sin turno de pensar: el capataz le da el próximo trabajo (encargo, comida, guardar, oficio…).
    // (un aviso o alguien que le habla tienen prioridad si queda tope para contestar)
    if (p?.work && !((newsPending || chatNow) && budgetOk(true))) {
      const j = nextJob(K, o, cs);
      if (j) {
        const r = await act(j.act, j.args);
        mem.decided(o.time.clock, j.act, j.args, { ok: !!r.ok, message: `(capataz: ${j.why}) ${r.message || r.error || ""}` });
        console.log(`[${o.time.clock}] ${d.name} (capataz: ${j.why}) → ${r.message || r.error}`);
        countPilot("capataz");
        if (r.ok) { ps.source = "capataz"; busy = true; }
        else jobRefused(cs, j.key);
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
      if (o.you.doing && REFLECT_EVERY && mem.needsReflection(REFLECT_EVERY)) await reflect(d, mem);
      continue;
    }
    if (urgent && Date.now() - last < MIN_GAP / 4) continue;
    if (!budgetOk(urgent)) { await sleep(60_000); continue; }
    newsPending = false;
    if (reason === "peligro") askedAbout(ps, p.about, o.you.health);
    last = Date.now();
    if (reason === "charla") chatTimes.push(last);
    const told = toldMe.length ? `Te hablaron (contestá solo si hace falta, y con una acción si prometés algo):\n${toldMe.map(t => `- ${marcarAviso(t)}`).join("\n")}\n\n` : "";
    toldMe = [];
    // plan del día: la primera decisión de cada día de juego pide anotar un plan (va en la misma llamada, no gasta otra)
    const day = Number(/Día (\d+)/.exec(o.time.clock)?.[1] || 0);
    const newDay = day && mem.data.planDay !== day;
    // lo que hace el capataz, en una línea (si lo que está haciendo se lo dio él)
    const foreman = `${metaView(o, cs)} Tu capataz trabaja con estas prioridades: ${cs.prio.join(", ")}.${o.you.doing && ps.source === "capataz" ? ` Ahora te tiene haciendo: ${o.you.doing}.` : ""}\n`;
    let res;
    try {
      res = await client.beta.messages.create({
        model: MODEL, max_tokens: 4000, ...FALLBACK,
        output_config: { effort: "low" },
        // 1 hora: cada enano decide más o menos cada 8,5 minutos, y una caché de 5 minutos se vencía entre una decisión y la otra.
        system: [{ type: "text", text: common, cache_control: { type: "ephemeral", ttl: "1h" } }, { type: "text", text: me }],
        tools,
        messages: [{ role: "user", content: `${mem.forPrompt(saber.list)}\n\nEsto es lo que percibís ahora:\n${JSON.stringify(compact(o))}\n\n${fichasText(fichasFor(o, { food: rules.food }))}${foreman}${told}${newDay ? "Empieza un día nuevo: además de tu acción, anotá con note tu plan del día en 2 o 3 pasos, pensando en tu encargo. " : ""}Elegí tu próxima acción.` }],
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
await Promise.all(colony.map((d, i) => sleep(i * 5000).then(() => lineage(d))));
