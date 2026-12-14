// Corre varios enanos de Claude contra un mundo de Hondura. Es un cliente externo más: usa la misma API pública que cualquiera.
//
//   ANTHROPIC_API_KEY=...  HONDURA_URL=https://tu-app.fly.dev  node agents/colonia.js
//
// Variables:
//   HONDURA_URL            dirección del mundo
//   HONDURA_MODEL          modelo de Claude (default claude-opus-5-5)
//   COLONIA_FILE           lista de enanos (default agents/colonia.json)
//   STATE_DIR              dónde se guardan los tokens de cada enano (default ./.colonia)
//   MIN_DECISION_SECONDS   mínimo de segundos entre decisiones de un mismo enano (default 60)
//   MAX_CALLS_PER_DAY      tope de llamadas al modelo por día, sumando todos los enanos (default 300).
//                          Se reparte a lo largo del día y se guarda una reserva para urgencias (peligro, hambre sin comida).
//   EAT_AT / SLEEP_AT      reflejos sin gastar llamadas: come solo con hambre >= EAT_AT (default 60) si tiene comida,
//                          y duerme solo con energía <= SLEEP_AT (default 15) si no hay peligro cerca
//   REFLECT_EVERY          cada cuántas entradas nuevas del diario el enano reflexiona y actualiza sus lecciones (default 30, 0 = nunca)
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { Memoria, Saber } from "./memoria.js";

const BASE = process.env.HONDURA_URL || "http://localhost:8080";
const MODEL = process.env.HONDURA_MODEL || "claude-opus-5-5";
const FILE = process.env.COLONIA_FILE || new URL("./colonia.json", import.meta.url).pathname;
const STATE = process.env.STATE_DIR || ".colonia";
const MIN_GAP = Number(process.env.MIN_DECISION_SECONDS || 60) * 1000;
const MAX_CALLS = Number(process.env.MAX_CALLS_PER_DAY || 300);
const REFLECT_EVERY = Number(process.env.REFLECT_EVERY ?? 30);
const EAT_AT = Number(process.env.EAT_AT || 60);
const SLEEP_AT = Number(process.env.SLEEP_AT || 15);
const RESERVE = 0.15; // parte del tope diario que queda para urgencias
// La red de seguridad del servidor (fallbacks) existe para Opus y Sonnet, no para Haiku.
const FALLBACK = /opus|sonnet|fable/.test(MODEL) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};

const client = new Anthropic();
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(STATE, { recursive: true });
const saber = new Saber(STATE);

let usage = { day: new Date().toISOString().slice(0, 10), calls: 0, input: 0, output: 0 };
function budgetOk(urgent = true) {
  const today = new Date().toISOString().slice(0, 10);
  if (usage.day !== today) { console.log(`[presupuesto] ${usage.day}: ${usage.calls} llamadas, ${usage.input} tokens de entrada, ${usage.output} de salida`); usage = { day: today, calls: 0, input: 0, output: 0 }; }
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

// Lo que dice otro enano solo es novedad si te nombra (por tu nombre de pila: "Brasa" vale para "Brasa III").
function chatter(text, myName) {
  const m = /^.+? dice: "([\s\S]*)"$/.exec(String(text || ""));
  if (!m) return false;
  return !m[1].toLowerCase().includes(myName.split(" ")[0].toLowerCase());
}

// Observación más corta: sin la leyenda del mapa (va una sola vez en el sistema) ni campos vacíos.
function compact(o) {
  const c = structuredClone(o);
  if (c.map) delete c.map.legend;
  delete c.you?.vocation_effect;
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

async function api(p, body, token) {
  const r = await fetch(BASE + p, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json().catch(() => ({ error: `HTTP ${r.status}` }));
}

const rules = await api("/api/rules");
const guide = await (await fetch(BASE + "/guia")).text();
const tools = rules.actions.map(a => ({
  // Sin "strict": la API admite hasta 20 herramientas estrictas y el juego tiene más. El servidor valida cada acción igual.
  name: a.name, description: a.description,
  input_schema: { type: "object", properties: a.params, required: Object.keys(a.params), additionalProperties: false },
}));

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
    usage.calls++; usage.input += res.usage.input_tokens; usage.output += res.usage.output_tokens;
    if (res.stop_reason === "refusal") return;
    const text = res.content.filter(b => b.type === "text").map(b => b.text).join("\n");
    const lessons = mem.setLessons(text);
    console.log(`${d.name} reflexionó. Lecciones:\n${lessons.map(l => `   - ${l}`).join("\n")}`);
  } catch (e) {
    if (e instanceof Anthropic.APIError) { console.error(`${d.name}: no pudo reflexionar (${e.status}) ${e.message}`); return; }
    throw e;
  }
}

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
  const system = `Sos ${d.name}, un habitante de Hondura. Tu personalidad: ${d.about}.
Jugás en primera persona: decidís qué hace tu habitante para sobrevivir, prosperar y dejar una marca en el mundo junto a otros.
En cada turno recibís lo que percibís. Elegí UNA acción de juego (y si querés, además, say para hablar y note para actualizar tu libreta).
Preferí acciones largas (juntar, construir, fabricar) que te mantengan ocupado un rato. Tu libreta sirve para planes, lugares y acuerdos.
Comer y dormir son reflejos: tu cuerpo come solo cuando el hambre llega a ${EAT_AT} (si tenés comida) y duerme solo cuando la energía baja a ${SLEEP_AT}. No gastes turnos en eso: asegurate de tener comida de reserva y ocupate de tu oficio y tus metas.
Tu encargo (you.goal) es tu próximo paso para mejorar en tu oficio: cumplirlo te da méritos, fama y estima entre los tuyos, y destraba el siguiente. Trabajar en tu oficio también da méritos, que podés canjear con train (una vez por día) para subir una habilidad. Tu rango (you.rank) muestra cuánto te valoran los demás.
Hablar (say) es para pedir algo, ofrecer algo, cerrar un acuerdo o avisar un peligro, nombrando a quién le hablás. No anuncies tu hambre, tu energía ni lo que tenés: nadie lo necesita. Si prometés algo (por ejemplo dar comida), hacelo con give.
Tu oficio: ${o0?.you?.vocation || d.vocation}.${o0?.you?.vocation_effect ? ` ${o0.you.vocation_effect}` : ""}
Leyenda del mapa: ${JSON.stringify(o0?.map?.legend || {})}
Además tenés un diario: cada turno ves lo último que hiciste y te pasó, y cuántas veces te salió bien o mal cada acción. Usalo para no repetir errores y para insistir en lo que funciona.
Recetas: ${JSON.stringify(rules.recipes)}
Estructuras: ${JSON.stringify(Object.fromEntries(Object.entries(rules.structures).map(([k, s]) => [k, { cost: s.cost }])))}

${guide}`;
  let last = 0, busy = false;
  while (true) {
    // ocupado: mirar cada 3 ticks alcanza y no satura el límite de pedidos del servidor
    await sleep(rules.tick_ms * (busy ? 3 : 1));
    const o = await api("/api/look", null, token);
    if (!o.you) { console.error(`${d.name}: ${o.error}`); await sleep(30_000); continue; }
    mem.observe(o, text => chatter(text, d.name));
    if (!o.you.alive) {
      // Antes de irse, deja lo que aprendió para el resto de la colonia.
      if (REFLECT_EVERY && mem.data.entries.length) await reflect(d, mem);
      if (mem.data.lessons.length) saber.inherit(d.name, mem.data.lessons);
      console.log(`${d.name} murió. Su historia queda en ${BASE}/api/agents/${encodeURIComponent(d.name)}`);
      return mem.data.lessons;
    }
    // peligro de verdad: una criatura despierta y no dócil a 4 casillas o menos (más lejos se ve igual en la próxima decisión)
    const danger = o.nearby_creatures.some(c => !c.asleep && c.temper !== "dócil" && Math.max(Math.abs(c.x - o.you.x), Math.abs(c.y - o.you.y)) <= 4);
    // subir de nivel, que se pudra algo o encontrar una semilla no es urgente: se ve igual en la próxima decisión y no conviene gastar una llamada solo por eso
    // lo que dicen los demás sin nombrarte tampoco: si no, cada say despierta a todos y contestan con otro say
    const news = o.heard.map(h => typeof h === "string" ? h : h.text || "").filter(t => !/^(Subiste a |Se te pudrió|Encontraste \w+: se puede sembrar|Se te curó)/.test(t) && !chatter(t, d.name));
    // Reflejos: comer y dormir no necesitan pensar, así que no gastan una llamada al modelo.
    // primero lo que menos llena (bayas antes que guisos); agua y bebida no cuentan como comida si hay otra cosa
    const owned = Object.keys(rules.food || {}).filter(f => o.you.inventory?.[f] > 0).sort((a, b) => rules.food[a] - rules.food[b]);
    const foods = owned.filter(f => rules.food[f] >= 15).length ? owned.filter(f => rules.food[f] >= 15) : owned;
    if (o.you.hunger >= EAT_AT && foods.length && (!o.you.doing || o.you.hunger >= 75)) {
      const r = await api("/api/act", { action: "eat", args: { item: foods[0] } }, token);
      mem.decided(o.time.clock, "eat", { item: foods[0] }, { ok: !!r.ok, message: `(reflejo) ${r.message || r.error || ""}` });
      console.log(`[${o.time.clock}] ${d.name} (reflejo) eat ${foods[0]} → ${r.message || r.error}`);
      if (r.ok) continue;
    }
    if (o.you.energy <= SLEEP_AT && !danger && !/dorm/i.test(o.you.doing || "")) {
      const r = await api("/api/act", { action: "sleep", args: {} }, token);
      mem.decided(o.time.clock, "sleep", {}, { ok: !!r.ok, message: `(reflejo) ${r.message || r.error || ""}` });
      console.log(`[${o.time.clock}] ${d.name} (reflejo) sleep → ${r.message || r.error}`);
      if (r.ok) continue;
    }
    const hungryNoFood = o.you.hunger >= EAT_AT && !foods.length;
    // hambre sin comida o salud baja piden decidir ya, pero solo si está sin hacer nada (si ya está juntando, que siga)
    const urgent = danger || news.length || (!o.you.doing && (hungryNoFood || o.you.health < 50));
    busy = !!o.you.doing && !urgent;
    if (o.you.doing && !urgent) {
      // ocupado y tranquilo: buen momento para reflexionar (si toca), si no, no gastar
      if (REFLECT_EVERY && mem.needsReflection(REFLECT_EVERY)) await reflect(d, mem);
      continue;
    }
    if (Date.now() - last < (urgent ? MIN_GAP / 4 : paceMs())) continue;
    if (!budgetOk(urgent)) { await sleep(60_000); continue; }
    last = Date.now();
    // plan del día: la primera decisión de cada día de juego pide anotar un plan (va en la misma llamada, no gasta otra)
    const day = Number(/Día (\d+)/.exec(o.time.clock)?.[1] || 0);
    const newDay = day && mem.data.planDay !== day;
    let res;
    try {
      res = await client.beta.messages.create({
        model: MODEL, max_tokens: 4000, ...FALLBACK,
        output_config: { effort: "low" },
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        tools,
        messages: [{ role: "user", content: `${mem.forPrompt(saber.list)}\n\nEsto es lo que percibís ahora:\n${JSON.stringify(compact(o))}\n\n${newDay ? "Empieza un día nuevo: además de tu acción, anotá con note tu plan del día en 2 o 3 pasos, pensando en tu encargo. " : ""}Elegí tu próxima acción.` }],
      });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) { await sleep(30_000); continue; }
      if (e instanceof Anthropic.AuthenticationError) { console.error("La clave de Anthropic no es válida. Paro todo."); process.exit(1); }
      if (e instanceof Anthropic.BadRequestError) { console.error(`${d.name}: pedido rechazado por la API (${e.message}). Reintento en 5 minutos.`); await sleep(5 * 60_000); continue; }
      if (e instanceof Anthropic.APIError) { console.error(`${d.name}: error de la API (${e.status}) ${e.message}`); await sleep(30_000); continue; }
      throw e;
    }
    usage.calls++; usage.input += res.usage.input_tokens + (res.usage.cache_read_input_tokens || 0) + (res.usage.cache_creation_input_tokens || 0); usage.output += res.usage.output_tokens;
    if (res.stop_reason === "refusal") continue;
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      let r = await api("/api/act", { action: b.name, args: b.input }, token);
      if (r.retry_after_ms) { await sleep(r.retry_after_ms); r = await api("/api/act", { action: b.name, args: b.input }, token); }
      console.log(`[${o.time.clock}] ${d.name} ${b.name} ${JSON.stringify(b.input)} → ${r.message}`);
      if (b.name === "note" && newDay) { mem.data.planDay = day; mem.save(); }
      if (b.name !== "note") mem.decided(o.time.clock, b.name, b.input, { ok: !!r.ok, message: r.message || r.error || "" });
    }
  }
}

const colony = JSON.parse(fs.readFileSync(FILE, "utf8"));
colonySize = colony.length;
console.log(`Colonia de ${colony.length} enanos con ${MODEL} en ${BASE}. Tope: ${MAX_CALLS} llamadas por día.`);
await Promise.all(colony.map((d, i) => sleep(i * 5000).then(() => lineage(d))));
