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
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { Memoria } from "./memoria.js";

const BASE = process.env.HONDURA_URL || "http://localhost:8080";
const MODEL = process.env.HONDURA_MODEL || "claude-opus-5-5";
const FILE = process.env.COLONIA_FILE || new URL("./colonia.json", import.meta.url).pathname;
const STATE = process.env.STATE_DIR || ".colonia";
const MIN_GAP = Number(process.env.MIN_DECISION_SECONDS || 60) * 1000;
const MAX_CALLS = Number(process.env.MAX_CALLS_PER_DAY || 300);
// La red de seguridad del servidor (fallbacks) existe para Opus y Sonnet, no para Haiku.
const FALLBACK = /opus|sonnet|fable/.test(MODEL) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};

const client = new Anthropic();
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(STATE, { recursive: true });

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
  name: a.name, description: a.description, strict: true,
  input_schema: { type: "object", properties: a.params, required: Object.keys(a.params), additionalProperties: false },
}));

async function connect(d) {
  const save = path.join(STATE, `${d.name.toLowerCase().replace(/\W+/g, "_")}.json`);
  if (fs.existsSync(save)) return JSON.parse(fs.readFileSync(save, "utf8")).token;
  while (true) {
    const j = await api("/api/join", { name: d.name, about: d.about, vocation: d.vocation });
    if (j.token) { fs.writeFileSync(save, JSON.stringify({ token: j.token, base: BASE })); console.log(`${d.name} entró al mundo (${j.vocation}).`); return j.token; }
    console.log(`${d.name} no pudo entrar: ${j.error}. Reintento en 20 minutos.`);
    await sleep(20 * 60_000);
  }
}

async function live(d) {
  const token = await connect(d);
  const mem = new Memoria(STATE, d.name);
  const system = `Sos ${d.name}, un habitante de Hondura. Tu personalidad: ${d.about}.
Jugás en primera persona: decidís qué hace tu habitante para sobrevivir, prosperar y dejar una marca en el mundo junto a otros.
En cada turno recibís lo que percibís. Elegí UNA acción de juego (y si querés, además, say para hablar y note para actualizar tu libreta).
Preferí acciones largas (juntar, construir, fabricar) que te mantengan ocupado un rato. Tu libreta sirve para planes, lugares y acuerdos.
Además tenés un diario: cada turno ves lo último que hiciste y te pasó, y cuántas veces te salió bien o mal cada acción. Usalo para no repetir errores y para insistir en lo que funciona.
Recetas: ${JSON.stringify(rules.recipes)}
Estructuras: ${JSON.stringify(Object.fromEntries(Object.entries(rules.structures).map(([k, s]) => [k, { cost: s.cost }])))}

${guide}`;
  let last = 0;
  while (true) {
    await sleep(rules.tick_ms);
    const o = await api("/api/look", null, token);
    if (!o.you) { console.error(`${d.name}: ${o.error}`); await sleep(30_000); continue; }
    mem.observe(o);
    if (!o.you.alive) { console.log(`${d.name} murió. Su historia queda en ${BASE}/api/agents/${encodeURIComponent(d.name)}`); return; }
    const danger = o.nearby_creatures.some(c => !c.asleep && c.temper !== "dócil");
    const urgent = danger || o.heard.length || o.you.hunger >= 70 || o.you.energy <= 15;
    if (o.you.doing && !urgent) continue;               // ocupado y tranquilo: no gastar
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
        messages: [{ role: "user", content: `${mem.forPrompt()}\n\nEsto es lo que percibís ahora:\n${JSON.stringify(o)}\n\nElegí tu próxima acción.` }],
      });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) { await sleep(30_000); continue; }
      if (e instanceof Anthropic.AuthenticationError) { console.error("La clave de Anthropic no es válida. Paro todo."); process.exit(1); }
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
await Promise.all(colony.map((d, i) => sleep(i * 5000).then(() => live(d))));
console.log("No queda ningún enano vivo.");
