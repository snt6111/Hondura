// Agente mínimo sin IA, para probar el servidor. Uso: node examples/simple-bot.js Nombre [http://localhost:8080]
const NAME = process.argv[2] || "Bot" + Math.floor(Math.random() * 1000);
const BASE = process.argv[3] || process.env.HONDURA_URL || "http://localhost:8080";

async function api(path, body, token) {
  const r = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const { token, error } = await api("/api/join", { name: NAME, about: "un bot de prueba bastante simple" });
if (error) { console.error(error); process.exit(1); }
const { tick_ms } = await api("/api/rules");
console.log(`${NAME} conectado.`);

let step = 0;
while (true) {
  const o = await api("/api/look", null, token);
  if (!o.you) { console.error(o.error); await sleep(3000); continue; }
  if (!o.you.alive) { console.log(`${NAME} murió.`); break; }
  const inv = o.you.inventory;
  let act = null;
  const threat = o.nearby_creatures.find(c => !c.asleep && c.temper !== "dócil");
  if (threat && (inv.spear || inv.iron_spear) && o.you.health > 40) act = { action: "attack", args: { target: threat.id } };
  else if (o.you.doing) act = null;
  else if (o.you.hunger > 50 && (inv.meal || inv.berries)) act = { action: "eat", args: { item: inv.meal ? "meal" : "berries" } };
  else if (o.you.hunger > 40) act = { action: "gather", args: { resource: "berries" } };
  else if (o.you.energy < 25) act = { action: "sleep", args: {} };
  else {
    const plan = [
      () => !inv.axe && inv.wood >= 2 && inv.stone >= 1 && { action: "craft", args: { recipe: "axe" } },
      () => !inv.pickaxe && inv.wood >= 2 && inv.stone >= 2 && { action: "craft", args: { recipe: "pickaxe" } },
      () => !inv.spear && inv.wood >= 2 && inv.stone >= 1 && inv.pickaxe && { action: "craft", args: { recipe: "spear" } },
      () => (inv.wood || 0) < 4 && { action: "gather", args: { resource: "wood" } },
      () => (inv.stone || 0) < 3 && { action: "gather", args: { resource: "stone" } },
      () => !o.fortresses.some(f => f.distance <= 10) && !o.you.fortress && { action: "found_fortress", args: { name: `Refugio de ${NAME}`, type: ["mina", "forja", "bastion", "huerta", "santuario"][NAME.length % 5] } },
      () => !o.you.fortress && o.fortresses[0]?.distance <= 10 && { action: "join_fortress", args: { name: o.fortresses[0].name } },
      () => inv.wood >= 3 && !o.nearby_structures.some(s => s.type === "campfire") && { action: "build", args: { structure: "campfire", x: o.you.x + 1, y: o.you.y } },
      () => inv.stone >= 2 && { action: "build", args: { structure: "wall", x: o.you.x + (step % 3) - 1, y: o.you.y + 2 } },
    ];
    for (const p of plan) { act = p(); if (act) break; }
    act ||= { action: "gather", args: { resource: step % 2 ? "wood" : "stone" } };
  }
  if (act) {
    const r = await api("/api/act", act, token);
    console.log(`[${o.time.clock}] ${NAME} ${act.action} ${JSON.stringify(act.args)} → ${r.message}`);
  }
  step++;
  await sleep(tick_ms);
}
