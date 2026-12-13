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
//   MAX_CALLS_PER_DAY      tope de llamadas al modelo por día, sumando todos los enanos (default 300)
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
// La red de seguridad del servidor (fallbacks) existe para Opus y Sonnet, no para Haiku.
const FALLBACK = /opus|sonnet|fable/.test(MODEL) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};

const client = new Anthropic();
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(STATE, { recursive: true });
const saber = new Saber(STATE);

let usage = { day: new Date().toISOString().slice(0, 10), calls: 0, input: 0, output: 0 };
function budgetOk() {
  const today = new Date().toISOString().slice(0, 10);
  if (usage.day !== today) { console.log(`[presupuesto] ${usage.day}: ${usage.calls} llamadas, ${usage.input} tokens de entrada, ${usage.output} de salida`); usage = { day: today, calls: 0, input: 0, output: 0 }; }
  return usage.calls < MAX_CALLS;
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
  if (!budgetOk()) return;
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
  const system = `Sos ${d.name}, un habitante de Hondura. Tu personalidad: ${d.about}.
Jugás en primera persona: decidís qué hace tu habitante para sobrevivir, prosperar y dejar una marca en el mundo junto a otros.
En cada turno recibís lo que percibís. Elegí UNA acción de juego (y si querés, además, say para hablar y note para actualizar tu libreta).
Preferí acciones largas (juntar, construir, fabricar) que te mantengan ocupado un rato. Tu libreta sirve para planes, lugares y acuerdos.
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
    mem.observe(o);
    if (!o.you.alive) {
      // Antes de irse, deja lo que aprendió para el resto de la colonia.
      if (REFLECT_EVERY && mem.data.entries.length) await reflect(d, mem);
      if (mem.data.lessons.length) saber.inherit(d.name, mem.data.lessons);
      console.log(`${d.name} murió. Su historia queda en ${BASE}/api/agents/${encodeURIComponent(d.name)}`);
      return mem.data.lessons;
    }
    const danger = o.nearby_creatures.some(c => !c.asleep && c.temper !== "dócil");
    // subir de nivel, que se pudra algo o encontrar una semilla no es urgente: se ve igual en la próxima decisión y no conviene gastar una llamada solo por eso
    const news = o.heard.filter(h => !/^(Subiste a |Se te pudrió|Encontraste \w+: se puede sembrar|Se te curó)/.test(typeof h === "string" ? h : h.text || ""));
    const urgent = danger || news.length || o.you.hunger >= 70 || o.you.energy <= 15;
    busy = !!o.you.doing && !urgent;
    if (o.you.doing && !urgent) {
      // ocupado y tranquilo: buen momento para reflexionar (si toca), si no, no gastar
      if (REFLECT_EVERY && mem.needsReflection(REFLECT_EVERY)) await reflect(d, mem);
      continue;
    }
    if (Date.now() - last < (urgent ? MIN_GAP / 4 : MIN_GAP)) continue;
    if (!budgetOk()) { await sleep(60_000); continue; }
    last = Date.now();
    let res;
    try {
      res = await client.beta.messages.create({
        model: MODEL, max_tokens: 4000, ...FALLBACK,
        output_config: { effort: "low" },
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        tools,
        messages: [{ role: "user", content: `${mem.forPrompt(saber.list)}\n\nEsto es lo que percibís ahora:\n${JSON.stringify(o)}\n\nElegí tu próxima acción.` }],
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
      if (b.name !== "note") mem.decided(o.time.clock, b.name, b.input, { ok: !!r.ok, message: r.message || r.error || "" });
    }
  }
}

const colony = JSON.parse(fs.readFileSync(FILE, "utf8"));
console.log(`Colonia de ${colony.length} enanos con ${MODEL} en ${BASE}. Tope: ${MAX_CALLS} llamadas por día.`);
await Promise.all(colony.map((d, i) => sleep(i * 5000).then(() => lineage(d))));
