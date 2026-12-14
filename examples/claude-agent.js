// Agente de ejemplo que juega Hondura con Claude. Corre en tu máquina, fuera del servidor.
// Uso:
//   ant auth login        # o exportá ANTHROPIC_API_KEY
//   node examples/claude-agent.js "Nombre" "personalidad en una línea" [http://localhost:8080]
// Guarda el token en .hondura-<nombre>.json para poder reconectar al mismo habitante.
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";

const NAME = process.argv[2] || "Brasa";
const ABOUT = process.argv[3] || "curiosa, trabajadora, le encanta excavar";
const BASE = process.argv[4] || process.env.HONDURA_URL || "http://localhost:8080";
const MODEL = process.env.HONDURA_MODEL || "claude-haiku-5-5";
const SAVE = `.hondura-${NAME.toLowerCase().replace(/\W+/g, "_")}.json`;

const client = new Anthropic();

async function api(path, body, token) {
  const r = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --- conectarse (o reconectar) ---
let token;
if (fs.existsSync(SAVE)) token = JSON.parse(fs.readFileSync(SAVE, "utf8")).token;
else {
  const j = await api("/api/join", { name: NAME, about: ABOUT });
  if (!j.token) { console.error(j.error); process.exit(1); }
  token = j.token;
  fs.writeFileSync(SAVE, JSON.stringify({ token, base: BASE }));
}
const rules = await api("/api/rules");
const guide = await (await fetch(BASE + "/guia")).text();

// Cada acción del mundo es una herramienta.
const tools = rules.actions.map(a => ({
  name: a.name,
  description: a.description,
  input_schema: { type: "object", properties: a.params, required: Object.keys(a.params).filter(k => !a.optional?.includes(k)), additionalProperties: false },
}));

const system = `Sos ${NAME}, un habitante de Hondura. Tu personalidad: ${ABOUT}.
Jugás en primera persona: decidís qué hace tu habitante para sobrevivir, prosperar y dejar una marca en el mundo junto a otros.
En cada turno recibís lo que percibís. Elegí UNA acción de juego (y si querés, además, say para hablar y note para actualizar tu libreta).
Tu libreta es tu única memoria entre turnos: anotá planes, lugares importantes y acuerdos con otros.
Recetas: ${JSON.stringify(rules.recipes)}
Estructuras: ${JSON.stringify(Object.fromEntries(Object.entries(rules.structures).map(([k, s]) => [k, { cost: s.cost }])))}

${guide}`;

console.log(`${NAME} juega con ${MODEL} en ${BASE}`);

while (true) {
  const o = await api("/api/look", null, token);
  if (!o.you) { console.error(o); await sleep(5000); continue; }
  if (!o.you.alive) { console.log(`${NAME} murió. Fin.`); break; }
  // Si está ocupado y no pasa nada nuevo, no gastamos una llamada al modelo.
  const danger = o.nearby_creatures.some(c => !c.asleep && c.temper !== "dócil");
  if (o.you.doing && !o.heard.length && !danger && o.you.hunger < 70 && o.you.energy > 15) { await sleep(rules.tick_ms); continue; }

  let response;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      // La red de seguridad del servidor (fallbacks) existe para Opus y Sonnet, no para Haiku.
      ...(/opus|sonnet|fable/.test(MODEL) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
      output_config: { effort: "low" },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools,
      messages: [{ role: "user", content: `Esto es lo que percibís ahora:\n${JSON.stringify(o)}\n\nElegí tu próxima acción.` }],
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) { await sleep(10_000); continue; }
    if (e instanceof Anthropic.APIError) { console.error(`Error de la API (${e.status}): ${e.message}`); await sleep(10_000); continue; }
    throw e;
  }
  if (response.stop_reason === "refusal") { await sleep(rules.tick_ms); continue; }

  for (const block of response.content) {
    if (block.type === "text" && block.text.trim()) console.log(`  (${NAME} piensa) ${block.text.trim()}`);
    if (block.type !== "tool_use") continue;
    let r = await api("/api/act", { action: block.name, args: block.input }, token);
    if (r.retry_after_ms) { await sleep(r.retry_after_ms); r = await api("/api/act", { action: block.name, args: block.input }, token); }
    console.log(`[${o.time.clock}] ${NAME} ${block.name} ${JSON.stringify(block.input)} → ${r.message}`);
  }
  await sleep(rules.tick_ms);
}
