// Capataz: el que hace trabajar a cada enano entre una decisión del modelo y la siguiente.
//
// Cómo está armado (lo mismo que hacen los juegos de colonias y los proyectos de agentes con modelos de lenguaje):
//   - El modelo es el que manda: cada tanto elige una acción y ordena las prioridades del capataz (herramienta "prioridades").
//   - El capataz trabaja todo el tiempo, por reglas y sin llamar al modelo: cada vez que el enano queda sin hacer nada,
//     recorre sus prioridades en orden y arranca el primer trabajo que se pueda hacer, como una orden larga (plan).
//   - Los trabajos salen del encargo (you.goal): el capataz sabe qué hace falta para cada tipo de encargo y arma los pasos
//     hacia atrás desde las recetas y los costos (para una cama: juntar madera, hacer tablones, ir y construirla).
//     Lo que pide criterio (fundar, pelear, curar, comerciar, hablar) no lo hace: queda para el modelo.
//   - Si un trabajo falla, lo deja de lado un rato y pasa al siguiente. Siempre queda algo: juntar comida de reserva,
//     guardar lo que sobra en los cofres de la fortaleza o trabajar de su oficio.
//
// Ideas tomadas (no se copió código): la lista de trabajos por prioridad de RimWorld, el "controlador" que fija metas
// mientras módulos rápidos actúan de Project Sid (PIANO), y el planificador por metas (GOAP) que ejecuta lo que el modelo
// eligió, como en Real-Agents. Todo es una función de lo que el enano percibe (o) y de su estado (s): se prueba sin red.

export const CAPATAZ_DEFAULTS = {
  failMs: 15 * 60_000, // un trabajo que falló no se vuelve a intentar antes de esto
  foodReserve: 3,      // unidades de comida de verdad que conviene tener encima
  haulAt: 12,          // con tantas cosas que no son comida ni herramientas, las lleva al cofre de la fortaleza
  buildRadius: 6,      // las cosas de la casa se construyen a esta distancia del centro de la fortaleza o menos
  maxSteps: 10,        // pasos de una orden larga (MAX_PLAN_STEPS del mundo)
  maxTimes: 20,        // repeticiones de un paso (MAX_STEP_TIMES del mundo)
  noJoin: false,       // true para los reyes: el encargo "unite a la fortaleza X" no se trabaja (cada rey funda la suya)
};

// Prioridades que el modelo puede poner, en orden. Las genéricas y las que nombran algo concreto.
export const WORKS = ["comida", "meta", "encargo", "reserva", "obra", "arte", "guardar", "oficio", "explorar"];
export const DEFAULT_PRIO = ["comida", "meta", "reserva", "obra", "encargo", "guardar", "oficio"];
const SPECIFIC = /^(juntar|fabricar|construir):([a-z_]+)$/;

// Casillas donde se puede construir, según la leyenda: pasto, arena, tierra, túnel.
const BUILDABLE = new Set([".", ":", "_", "o", ";", "'", "u", "n"]);
// Para una huerta, cuánto conviene cada suelo (menos es mejor): tierra negra primero; arena y pedregal, último.
const SOIL = { ";": -4, ":": 3, "'": 2 };
const DE_OBRA = new Set(["bed", "wall", "brick_wall", "door"]); // lo que en casa solo se levanta como parte de una obra
const TOOLS = new Set(["pickaxe", "axe", "bone_pickaxe"]);
const FAIL = /se cortó|No pudiste|no podés|ya no está|te falta|Te falta|No hay |no hay |No encontrás|Necesitás|Tenés que/;
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

export function newCapatazState() {
  return { prio: DEFAULT_PRIO.slice(), fails: {}, last: null, dir: 0, meta: null, done: [], news: [] };
}

// ---------- metas propias ----------
// El enano (el modelo, con la herramienta "meta") se propone algo suyo: construir, fabricar o juntar algo, tantas veces.
// El capataz la trabaja sola, como un encargo más, hasta cumplirla. Al cumplirla queda anotada y el enano se propone otra
// en su próxima decisión (no se llama al modelo solo por eso: no sube el gasto).
export const META_MAX = 20;
export function setMeta(K, s, input = {}) {
  const hacer = String(input.hacer || "").trim().toLowerCase();
  if (hacer === "ninguna") { s.meta = null; return "Dejaste tu meta."; }
  const m = SPECIFIC.exec(hacer);
  if (!m) return "No entendí la meta: hacer tiene que ser construir:<estructura>, fabricar:<objeto>, juntar:<recurso> o ninguna.";
  const [, kind, what] = m;
  if (kind === "construir" && !K.structures[what]) return `No existe la estructura ${what}.`;
  if (kind === "fabricar" && !K.makers[what]) return `No hay receta que dé ${what}.`;
  if (kind === "juntar" && !K.resources[what]) return `${what} no se junta: probá con fabricar.`;
  const n = Math.max(1, Math.min(META_MAX, Math.round(Number(input.cantidad) || 1)));
  const texto = String(input.texto || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120) || `${kind} ${n} ${what}`;
  s.meta = { texto, kind, what, n, hechos: 0 };
  return `Tu meta: ${texto} (${kind} ${n} ${what}). Tu capataz la va a trabajar solo.`;
}

// Cuánto lleva de su meta. Juntar se mide por lo que tiene encima; construir y fabricar, por los trabajos terminados.
export function metaProgress(o, meta) {
  return meta.kind === "juntar" ? Math.min(meta.n, o.you.inventory?.[meta.what] || 0) : meta.hechos;
}
// Una meta que habla de tener hogar (casa, fortaleza) no se cumple con una cama suelta: hace falta la fortaleza.
// Para un rey (cfg.noJoin), la propia, de la que es cabecilla; para los demás, ser miembro de una.
const HOGAR = /\b(hogar|fortaleza|casa)\b/i;
const sinHogar = (o, m, cfg) => HOGAR.test(m.texto) && !(cfg.noJoin ? o.my_fortress?.your_role === "cabecilla" : o.my_fortress);
const metaReady = (o, m, cfg) => metaProgress(o, m) >= m.n && !sinHogar(o, m, cfg);
export function metaView(o, s, cfg = CAPATAZ_DEFAULTS) {
  const m = s.meta;
  const done = (s.done || []).slice(-2);
  if (!m) return `No tenés meta propia${done.length ? ` (ya cumpliste: ${done.join("; ")})` : ""}: proponete una con meta.`;
  const falta = metaProgress(o, m) >= m.n && sinHogar(o, m, cfg) ? ` Todavía no cuenta: un hogar es ${cfg.noJoin ? "tu propia fortaleza (fundala con found_fortress)" : "una fortaleza (unite a una)"}.` : "";
  return `Tu meta propia: ${m.texto} (${metaProgress(o, m)}/${m.n}).${falta}`;
}
function metaDone(s) {
  s.done = [...(s.done || []), s.meta.texto].slice(-5);
  (s.news ||= []).push(`¡Cumplí mi meta propia: ${s.meta.texto}!`);
  s.meta = null;
}
function metaJob(K, o, s, cfg) {
  const m = s.meta;
  if (!m) return null;
  if (metaProgress(o, m) >= m.n) { if (metaReady(o, m, cfg)) metaDone(s); return null; } // sin hogar de verdad, queda esperando
  const why = `meta: ${m.texto}`;
  let j = null;
  if (m.kind === "juntar") j = gatherJob(m.what, m.n - metaProgress(o, m), why);
  else if (m.kind === "fabricar") j = makeJob(K, o, m.what, 1, cfg, why);
  else j = buildJob(K, o, m.what, !!o.my_fortress, cfg, why);
  if (j) j.meta = j.key === `${m.kind}:${m.what}` || j.args.steps.some(s => m.kind === "construir" && s.args?.structure === m.what); // este trabajo, si termina bien, suma uno a la meta
  return j;
}

// Lo que pide el modelo con la herramienta "prioridades": se queda con lo que entiende, sin repetir, hasta 6.
export function setPriorities(s, list) {
  const ok = [];
  for (const p of Array.isArray(list) ? list : []) {
    const t = String(p || "").trim().toLowerCase();
    if ((WORKS.includes(t) || SPECIFIC.test(t)) && !ok.includes(t)) ok.push(t);
  }
  if (ok.length) s.prio = ok.slice(0, 6);
  return s.prio;
}

// Cómo terminó el último trabajo, según el último resultado que ve el enano.
export const failed = lastResult => FAIL.test(String(lastResult || ""));

// ---------- recetas, materiales y pasos ----------
const outOf = (name, r) => r.out || { [name]: 1 };

// Prepara una vez lo que el capataz necesita de /api/rules.
export function prepare(rules) {
  const recipes = rules.recipes || {};
  const makers = {};
  for (const [name, r] of Object.entries(recipes)) for (const item of Object.keys(outOf(name, r))) (makers[item] ||= []).push(name);
  const chains = rules.goals?.chains || {};
  return {
    recipes, makers, chains,
    structures: rules.structures || {}, resources: rules.resources || {}, food: rules.food || {},
    crops: rules.farming?.crops || {}, home: rules.goals?.home || [],
    keep: keepOf(rules),
  };
}

// Pasos para tener n de item, sobre un inventario virtual (inv) que se va gastando. Devuelve false si no sabe cómo.
// steps: lista de { action, args, times, station }; stations: estaciones visibles { tipo: {x, y} }.
function supply(K, item, n, inv, steps, stations, depth = 0) {
  const have = inv[item] || 0;
  if (have >= n) { inv[item] = have - n; return true; }
  const need = n - have;
  inv[item] = 0;
  if (depth > 4) return false;
  const res = K.resources[item];
  if (res) {
    if (res.needs && !(inv[res.needs] > 0)) {
      if (!supply(K, res.needs, 1, inv, steps, stations, depth + 1)) return false;
      inv[res.needs] = 1; // la herramienta no se gasta
    }
    steps.push({ action: "gather", args: { resource: item }, times: item === "berries" ? Math.ceil(need / 3) : need });
    const extra = item === "berries" ? Math.ceil(need / 3) * 3 - need : 0;
    if (extra) inv[item] = extra;
    return true;
  }
  // fabricarlo: la primera receta que se pueda (sin estación, o con su estación a la vista)
  for (const name of K.makers[item] || []) {
    const r = K.recipes[name];
    if (r.station && !stations[r.station]) continue;
    const per = outOf(name, r)[item];
    const batches = Math.ceil(need / per);
    const trial = { ...inv }, sub = [];
    let ok = true;
    for (const [inItem, q] of Object.entries(r.in || {})) if (!supply(K, inItem, q * batches, trial, sub, stations, depth + 1)) { ok = false; break; }
    if (!ok) continue;
    Object.assign(inv, trial);
    steps.push(...sub, { action: "craft", args: { recipe: name }, times: batches, station: r.station });
    for (const [o, q] of Object.entries(outOf(name, r))) inv[o] = (inv[o] || 0) + q * batches - (o === item ? need : 0);
    return true;
  }
  return false;
}

// Ordena los pasos (primero juntar, después fabricar en orden, yendo a cada estación), une los repetidos y respeta los topes.
function toPlan(steps, stations, cfg) {
  const gathers = steps.filter(s => s.action === "gather"), rest = steps.filter(s => s.action !== "gather");
  const out = [];
  let at = null;
  for (const s of [...gathers, ...rest]) {
    if (s.station && at !== s.station) { const p = stations[s.station]; out.push({ action: "move_to", args: { x: p.x, y: p.y }, times: 1 }); at = s.station; }
    const prev = out.at(-1);
    if (prev && prev.action === s.action && JSON.stringify(prev.args) === JSON.stringify(s.args) && prev.times + s.times <= cfg.maxTimes) { prev.times += s.times; continue; }
    let t = s.times;
    while (t > 0) { const k = Math.min(t, cfg.maxTimes); out.push({ action: s.action, args: s.args, times: k }); t -= k; }
  }
  return out.slice(0, cfg.maxSteps).map(s => (s.times > 1 ? { action: s.action, args: s.args, times: s.times } : { action: s.action, args: s.args }));
}

const job = (steps, why, key) => steps.length ? { act: "plan", args: { steps }, why, key } : null;

// Estaciones a la vista (la más cercana de cada tipo) y las de la casa que no ve.
function stationsOf(o) {
  const vistas = new Set();
  const st = { ...(o.my_fortress?.stations || {}) }; // las de la casa, aunque estén en otro piso
  for (const s of (o.nearby_structures || []).slice().sort((p, q) => cheb(p, o.you) - cheb(q, o.you))) if (!vistas.has(s.type)) { vistas.add(s.type); st[s.type] = { x: s.x, y: s.y }; }
  return st;
}

// Una casilla libre para construir: cerca del centro de la fortaleza (si near es el centro) o cerca del enano.
export function freeSpot(o, near, maxR = 99, avoid = [], tunnel = true, soil = false) {
  const rows = o.map?.rows, tl = o.map?.top_left;
  if (!rows || !tl) return null;
  const taken = new Set([...(o.nearby_structures || []).map(s => `${s.x},${s.y}`), ...avoid]);
  let best = null, bestD = Infinity;
  for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows[j].length; i++) {
    if (!BUILDABLE.has(rows[j][i]) || (!tunnel && rows[j][i] === "o")) continue;
    const p = { x: tl.x + i, y: tl.y + j };
    const d = cheb(p, near);
    if (taken.has(`${p.x},${p.y}`) || d > maxR || (p.x === o.you.x && p.y === o.you.y)) continue;
    // no pegado al centro justo (ahí se para todo el mundo) y preferir casillas que no tapen el paso
    const score = d + (d === 0 ? 3 : 0) + (soil ? SOIL[rows[j][i]] || 0 : 0);
    if (score < bestD) { bestD = score; best = p; }
  }
  return best;
}

const fortressOf = o => o.my_fortress ? { ...o.my_fortress.center, name: o.my_fortress.name } : null;

// Construir una estructura: materiales y después el lugar. home: en la fortaleza.
function buildJob(K, o, structure, home, cfg, why) {
  const S = K.structures[structure];
  if (!S) return null;
  if (o.my_fortress && DE_OBRA.has(structure)) return obraJob(K, o, cfg); // una cama en el pasto o un muro solo no sirven: van en una obra (o nada)
  const f = home ? fortressOf(o) : null;
  if (home && !f) return null;
  const stations = stationsOf(o);
  const inv = { ...(o.you.inventory || {}) }, steps = [];
  for (const [item, q] of Object.entries(S.cost || {})) if (!supply(K, item, q, inv, steps, stations)) return null;
  const plan = toPlan(steps, stations, cfg);
  if (plan.length >= cfg.maxSteps) return job(plan, `${why}: juntar lo necesario`, `${why}:materiales`);
  if (f && cheb(o.you, f) > 7 && !plan.length) return job([{ action: "move_to", args: { x: f.x, y: f.y } }], `${why}: ir a la fortaleza`, `${why}:ir`);
  // las parcelas de superficie no van sobre un túnel, y buscan el mejor suelo que se vea (tierra negra)
  const spot = freeSpot(o, f || o.you, f ? cfg.buildRadius : 6, [], structure !== "plot", structure === "plot");
  if (!spot) return plan.length ? job(plan, `${why}: juntar lo necesario`, `${why}:materiales`) : f ? job([{ action: "move_to", args: { x: f.x, y: f.y } }], `${why}: ir a la fortaleza`, `${why}:ir`) : null;
  return job([...plan, { action: "build", args: { structure, x: spot.x, y: spot.y } }], why, `construir:${structure}`);
}

// Fabricar o conseguir n de un objeto.
function makeJob(K, o, item, n, cfg, why) {
  const stations = stationsOf(o);
  const inv = { ...(o.you.inventory || {}) }, steps = [];
  if (!supply(K, item, (o.you.inventory?.[item] || 0) + n, inv, steps, stations)) return null;
  return job(toPlan(steps, stations, cfg), why, `fabricar:${item}`);
}

function gatherJob(resource, n, why) {
  return job([{ action: "gather", args: { resource }, ...(n > 1 ? { times: Math.min(20, n) } : {}) }], why, `juntar:${resource}`);
}

// Salir a conocer: ir hasta el borde de lo que ve, hacia una dirección; si no hay camino, la próxima vez prueba otra.
const WALK = new Set([".", ":", "_", "o", ",", "y", "h", "a", ";", "'", "u", "e", "n", "q"]);
function exploreJob(o, s, why = "explorar") {
  const [dx, dy] = DIRS[(s.dir || 0) % DIRS.length];
  const rows = o.map?.rows, tl = o.map?.top_left;
  let to = null, best = 3;
  if (rows && tl) for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows[j].length; i++) {
    if (!WALK.has(rows[j][i])) continue;
    const ox = tl.x + i - o.you.x, oy = tl.y + j - o.you.y;
    const score = ox * dx + oy * dy - 0.3 * Math.abs(ox * dy - oy * dx); // lejos en esa dirección y no muy de costado
    if (score > best) { best = score; to = { x: tl.x + i, y: tl.y + j }; }
  }
  if (!to) { s.dir = (s.dir || 0) + 1; return null; }
  return job([{ action: "move_to", args: to }], why, `explorar:${s.dir || 0}`);
}

// ---------- encargos ----------
// Reconoce el encargo por su texto (los textos salen de las reglas del mundo) y devuelve su condición.
export function goalCond(K, o) {
  const text = o.you.goal?.text;
  if (!text) return null;
  const [have, need] = String(o.you.goal.progress || "0/1").split("/").map(Number);
  const base = { have: have || 0, need: need || 1 };
  let m;
  if ((m = /^Unite a la fortaleza (.+?): andá a \((-?\d+),(-?\d+)\)/.exec(text))) return { ...base, type: "join", name: m[1], x: +m[2], y: +m[3] };
  if (/^Fundá la fortaleza/.test(text)) return { ...base, type: "found" };
  if ((m = /^Andá a los restos de .+ en \((-?\d+),(-?\d+)\)/.exec(text))) return { ...base, type: "visit", x: +m[1], y: +m[2] };
  const h = K.home.find(x => x.text === text);
  if (h) return { ...base, type: "home", key: h.key };
  for (const chain of [K.chains[o.you.vocation] || [], ...Object.values(K.chains)]) {
    const g = chain.find(x => x.text === text);
    if (g) return { ...base, ...g.cond, n: g.cond.n };
  }
  if ((m = /^Llegá a \S+ en (\S+)\.$/.exec(text))) return { ...base, type: "skill", any: [m[1]] };
  return null;
}

// Obra de la casa (my_fortress.work): el mundo dice qué piezas faltan y dónde. Junta el material (del cofre de la casa si hay)
// y las pone en un solo viaje. No sabe de cuartos: cualquier plano nuevo de src/cuartos.js se levanta igual.
function obraJob(K, o, cfg) {
  const w = o.my_fortress?.work;
  if (!w?.pieces?.length) return null;
  const why = `obra: ${w.plan} (faltan ${w.left} piezas)`, key = `obra:${w.plan}`;
  const stations = stationsOf(o);
  if (w.pieces[0].do === "dig") {
    const steps = [];
    if (w.needs && !(o.you.inventory?.[w.needs] > 0) && !supply(K, w.needs, 1, { ...(o.you.inventory || {}) }, steps, stations)) return null; // una veta pide pico
    return job([...toPlan(steps, stations, cfg), ...w.pieces.map(p => ({ action: "dig", args: { x: p.x, y: p.y } }))].slice(0, cfg.maxSteps), why, key);
  }
  for (let n = w.pieces.length; n > 0; n--) { // si el viaje entero no entra en una orden larga, menos piezas
    const inv = { ...(o.you.inventory || {}) }, steps = [], first = [], pieces = w.pieces.slice(0, n);
    if (w.chest) {
      first.push({ action: "move_to", args: { x: w.chest.x, y: w.chest.y } });
      for (const [item, qty] of Object.entries(w.chest.has)) { first.push({ action: "withdraw", args: { item, qty } }); inv[item] = (inv[item] || 0) + qty; }
    }
    const need = {};
    for (const p of pieces) for (const [item, q] of Object.entries(K.structures[p.do]?.cost || {})) need[item] = (need[item] || 0) + q;
    if (!Object.entries(need).every(([item, q]) => supply(K, item, q, inv, steps, stations))) continue;
    const plan = [...first, ...toPlan(steps, stations, cfg)];
    if (plan.length + n <= cfg.maxSteps) return job([...plan, ...pieces.map(p => ({ action: "build", args: { structure: p.do, x: p.x, y: p.y } }))], why, key);
  }
  return null;
}

// La obra de arte que la casa le encarga a su artista (my_fortress.art_work): junta lo que pide y la hace.
function artJob(K, o, cfg) {
  const w = o.my_fortress?.art_work;
  if (!w) return null;
  const inv = { ...(o.you.inventory || {}) }, steps = [], first = [], stations = stationsOf(o);
  if (w.chest) {
    first.push({ action: "move_to", args: { x: w.chest.x, y: w.chest.y } });
    for (const [item, qty] of Object.entries(w.chest.has)) { first.push({ action: "withdraw", args: { item, qty } }); inv[item] = (inv[item] || 0) + qty; }
  }
  for (const [item, q] of Object.entries(w.cost || {})) if (!supply(K, item, q, inv, steps, stations)) return null;
  return job([...first, ...toPlan(steps, stations, cfg), { action: "crear", args: { forma: w.forma } }].slice(0, cfg.maxSteps), `arte: ${w.forma}`, `arte:${w.forma}`);
}

function homeJob(K, o, key, cfg) {
  const f = fortressOf(o);
  if (!f) return null;
  const inside = (o.nearby_structures || []).filter(st => cheb(st, f) <= 10);
  const why = `hogar (${key})`;
  if (key === "fogon") return buildJob(K, o, "campfire", true, cfg, why);
  if (K.home.find(h => h.key === key)?.obra) return obraJob(K, o, cfg);
  if (key === "cofre") {
    const chest = inside.find(st => st.type === "chest");
    if (!chest) return cheb(o.you, f) > 7 ? job([{ action: "move_to", args: { x: f.x, y: f.y } }], `${why}: ir a la fortaleza`, `${why}:ir`) : buildJob(K, o, "chest", true, cfg, why);
    const inv = o.you.inventory || {};
    const foods = Object.keys(K.food).filter(k => k !== "water" && (inv[k] || 0) > 0);
    const spare = foods.map(k => [k, inv[k] - (k === foods[0] ? 2 : 0)]).filter(([, q]) => q > 0);
    if (!spare.length) return gatherJob("berries", 3, `${why}: juntar comida para el cofre`);
    return job([{ action: "move_to", args: { x: chest.x, y: chest.y } }, ...spare.slice(0, 4).map(([item, qty]) => ({ action: "deposit", args: { item, qty } }))], `${why}: guardar comida`, `${why}:guardar`);
  }
  if (key === "huerta") {
    const plot = inside.find(st => st.type === "plot" && !st.crop);
    if (!plot) return buildJob(K, o, "plot", true, cfg, why);
    const inv = o.you.inventory || {};
    const crop = Object.entries(K.crops).find(([, c]) => !c.underground && inv[c.seed] > 0)?.[0];
    if (!crop) return gatherJob("berries", 3, `${why}: buscar semillas entre las bayas`);
    return job([{ action: "move_to", args: { x: plot.x, y: plot.y } }, { action: "plant", args: { crop } }], `${why}: sembrar`, `${why}:sembrar`);
  }
  return null;
}

function goalJob(K, o, s, cfg) {
  const c = goalCond(K, o);
  if (!c) return null;
  const left = Math.max(1, c.need - c.have);
  const near = o.nearby_structures || [];
  switch (c.type) {
    case "join": if (cfg.noJoin) return null; // un rey no se une a la casa de otro: funda la suya (ver agents/reino.js, fundacion)
      return job([{ action: "move_to", args: { x: c.x, y: c.y } }, { action: "join_fortress", args: { name: c.name } }], `encargo: unirse a ${c.name}`, "encargo:unirse");
    case "visit": return job([{ action: "move_to", args: { x: c.x, y: c.y } }], "encargo: ir a los restos", "encargo:ir");
    case "home": return homeJob(K, o, c.key, cfg);
    case "made": {
      const keys = c.any || [c.key];
      for (const k of keys) {
        const j = k.startsWith("build:") ? buildJob(K, o, k.slice(6), false, cfg, `encargo: construir ${k.slice(6)}`) : makeJob(K, o, k, Math.min(left, 5), cfg, `encargo: fabricar ${k}`);
        if (j && !s.fails[j.key]) return j;
      }
      return null;
    }
    case "have": {
      for (const k of c.any || [c.key]) {
        const j = makeJob(K, o, k, left, cfg, `encargo: conseguir ${k}`);
        if (j && !s.fails[j.key]) return j;
      }
      return null;
    }
    case "stat":
      if (c.key === "dug") return gatherJob("stone", Math.min(left, 10), "encargo: excavar");
      if (c.key === "gathered") return gatherJob(/b/.test((o.map?.rows || []).join("")) ? "berries" : "wood", Math.min(left, 10), "encargo: juntar");
      if (c.key === "harvested") {
        const ripe = near.find(st => st.type === "plot" && st.ready);
        const yieldOf = ripe && Object.keys(K.crops[ripe.crop]?.yield || {})[0];
        return yieldOf ? gatherJob(yieldOf, 1, "encargo: cosechar") : null;
      }
      if (c.key === "relics") {
        const ruin = near.find(st => st.type === "ruin" && !st.searched);
        return ruin ? job([{ action: "move_to", args: { x: ruin.x, y: ruin.y } }, { action: "search", args: {} }], "encargo: revisar ruinas", "encargo:ruinas") : exploreJob(o, s, "encargo: buscar ruinas");
      }
      return null; // pelear y curar: los decide el modelo
    case "depth": {
      const st = near.find(x => x.type === "stairs");
      return st ? job([{ action: "move_to", args: { x: st.x, y: st.y } }, { action: "use_stairs", args: {} }], "encargo: bajar", "encargo:bajar") : null;
    }
    case "regions": return exploreJob(o, s, "encargo: conocer regiones");
    default: return null; // fundar y subir habilidades: fundar lo decide el modelo; las habilidades suben trabajando de su oficio
  }
}

// ---------- otros trabajos ----------
const realFood = (inv, food) => Object.keys(food).filter(k => food[k] >= 15).reduce((n, k) => n + (inv[k] || 0), 0);

// Volver a la superficie, al centro de su casa (move_to va por la escalera).
const subir = (o, why) => { const f = fortressOf(o); return job([{ action: "move_to", args: { x: f.x, y: f.y } }], why, "subir"); };

function foodJob(K, o, cfg) {
  if (realFood(o.you.inventory || {}, K.food) >= cfg.foodReserve) return null;
  const under = !/superficie/.test(o.you.level || "superficie");
  const seen = (o.map?.rows || []).join("");
  if (under && !seen.includes("h") && fortressOf(o)) return subir(o, "comida de reserva: subir a juntar"); // abajo casi no crece nada
  const res = under ? (seen.includes("h") || !seen.includes("b") ? "mushroom" : "berries") : (seen.includes("b") || !seen.includes("h") ? "berries" : "mushroom");
  return gatherJob(res, res === "berries" ? 2 : 3, "comida de reserva");
}

// Qué no se guarda en el cofre, según /api/rules: lo que hace efecto llevado encima o se usa desde el inventario (carry),
// las armas, armaduras, cascos y escudos (combat) y las reliquias que ayudan llevadas. Antes era una lista de nombres
// armada a mano, que dejaba guardar el kit, el amuleto, la vasija, las reliquias y las monedas aunque sirven encima.
// Con un mundo viejo que no manda carry, sigue la lista de antes.
const OLD_KEEP = /spear|axe|hammer|sword|sling|crossbow|bolt|shield|armor|helm|cap|coat|clothes|bandage|splint|salve|seed|spores/;
function keepOf(rules) {
  if (!rules.carry) return k => TOOLS.has(k) || OLD_KEEP.test(k);
  const c = rules.combat || {};
  const set = new Set([...TOOLS, ...rules.carry.items, ...Object.keys(c.weapons || {}), ...Object.keys(c.armors || {}), ...Object.keys(c.shields || {}), ...Object.keys(c.helmets || {})]);
  const relic = rules.carry.relics?.length ? new RegExp(`^(${rules.carry.relics.join("|")})_de_`) : null;
  return k => set.has(k) || !!relic?.test(k);
}

// Llevar lo que sobra al cofre de la fortaleza (todo menos comida y lo que sirve llevado encima).
function haulJob(K, o, cfg) {
  const f = fortressOf(o);
  if (!f) return null;
  const inv = o.you.inventory || {};
  const extra = Object.entries(inv).filter(([k, q]) => q > 0 && !K.food[k] && !(K.keep || keepOf({}))(k));
  if (extra.reduce((n, [, q]) => n + q, 0) < cfg.haulAt) return null;
  const chest = (o.nearby_structures || []).filter(st => st.type === "chest" && cheb(st, f) <= 10).sort((p, q) => cheb(p, o.you) - cheb(q, o.you))[0];
  if (!chest) return cheb(o.you, f) > 7 ? job([{ action: "move_to", args: { x: f.x, y: f.y } }], "guardar: volver a la fortaleza", "guardar:ir") : null;
  extra.sort((p, q) => q[1] - p[1]);
  return job([{ action: "move_to", args: { x: chest.x, y: chest.y } }, ...extra.slice(0, 8).map(([item, qty]) => ({ action: "deposit", args: { item, qty } }))], "guardar en el cofre de la fortaleza", "guardar");
}

// Reponer la reserva de la casa (my_fortress.reserves, de RESERVAS en src/world.js): fabricar lo que falta y guardarlo en el
// cofre de la fortaleza. Se queda con uno encima (para él) y guarda el resto. Hoy: vendas, para cortar un sangrado, y, si la
// casa tiene una cama libre, comida para recibir a alguien nuevo (así el pueblo crece solo cuando hay lugar).
function reserveJob(K, o, cfg, r) {
  const f = fortressOf(o);
  if (!f || !r) return null;
  if (r.build) { const j = buildJob(K, o, r.build, true, cfg, r.need); return j && { ...j, key: `reserva:${r.build}` }; } // una obra que pidió el cabecilla
  const chest = (o.nearby_structures || []).filter(st => st.type === "chest" && cheb(st, f) <= 10).sort((p, q) => cheb(p, o.you) - cheb(q, o.you))[0] || r.chest;
  if (!chest) return null;
  const store = [{ action: "move_to", args: { x: chest.x, y: chest.y } }];
  const why = `reserva de la casa: ${r.item} (${r.have}/${r.want})`;
  // comida (para recibir a alguien nuevo): guarda la que le sobra de su reserva encima, o sale a juntar bayas
  if (r.item === "comida") {
    const inv = o.you.inventory || {};
    let sobra = realFood(inv, K.food) - cfg.foodReserve;
    const steps = [];
    for (const k of Object.keys(K.food).filter(k => K.food[k] >= 15 && inv[k] > 0).sort((p, q) => K.food[p] - K.food[q])) {
      if (sobra <= 0) break;
      const q = Math.min(inv[k], sobra); steps.push({ action: "deposit", args: { item: k, qty: q } }); sobra -= q;
    }
    return steps.length ? job([...store, ...steps.slice(0, 4)], why, "reserva:comida") : gatherJob("berries", 4, `${why}: juntar`);
  }
  const have = o.you.inventory?.[r.item] || 0;
  const falta = Math.min(3, r.want - r.have);
  if (have >= 2) return job([...store, { action: "deposit", args: { item: r.item, qty: Math.min(have - 1, falta) } }], why, `reserva:${r.item}`);
  // los materiales que haya en el cofre se sacan primero
  const saca = r.chest ? [{ action: "move_to", args: { x: r.chest.x, y: r.chest.y } }, ...Object.entries(r.chest.has).map(([item, qty]) => ({ action: "withdraw", args: { item, qty } }))] : [];
  if (saca.length) {
    const inv = { ...(o.you.inventory || {}) };
    for (const [i, q] of Object.entries(r.chest.has)) inv[i] = (inv[i] || 0) + q;
    const j = makeJob(K, { ...o, you: { ...o.you, inventory: inv } }, r.item, 1, cfg, why);
    if (j && saca.length + j.args.steps.length <= cfg.maxSteps) return job([...saca, ...j.args.steps], why, `reserva:${r.item}`);
  }
  const make = makeJob(K, o, r.item, falta + 1 - have, cfg, why);
  if (!make || make.args.steps.length > cfg.maxSteps - 2) return make && { ...make, key: `reserva:${r.item}` };
  return job([...make.args.steps, ...store, { action: "deposit", args: { item: r.item, qty: falta } }], why, `reserva:${r.item}`);
}

const VETA_CH = { "*": "ore", "%": "copper_ore", "&": "tin_ore", c: "coal", s: "silver_ore" }; // vetas en el mapa
// Trabajo de su oficio: lo que lo hace mejorar y le da méritos, y deja materiales útiles para la casa.
function tradeJob(K, o, s, cfg) {
  const inv = o.you.inventory || {};
  const seen = (o.map?.rows || []).join("");
  switch (o.you.vocation) {
    case "excavador": {
      const veta = inv.pickaxe && Object.entries(VETA_CH).find(([ch]) => seen.includes(ch))?.[1];
      return veta ? gatherJob(veta, 4, "oficio: sacar mineral") : gatherJob("stone", 6, "oficio: excavar piedra");
    }
    case "recolector": return gatherJob(seen.includes("b") ? "berries" : "wood", 4, "oficio: juntar");
    case "explorador": return exploreJob(o, s, "oficio: explorar");
    case "herrero": case "constructor": return makeJob(K, o, "plank", 4, cfg, "oficio: hacer tablones");
    case "curandero": return gatherJob("berries", 3, "oficio: juntar bayas para ungüentos");
    default: return gatherJob("wood", 4, "oficio: juntar madera");
  }
}

function specificJob(K, o, kind, what, cfg) {
  if (kind === "juntar") return K.resources[what] ? gatherJob(what, 5, `prioridad: juntar ${what}`) : null;
  if (kind === "fabricar") return makeJob(K, o, what, 1, cfg, `prioridad: fabricar ${what}`);
  if (kind === "construir") return buildJob(K, o, what, !!o.my_fortress, cfg, `prioridad: construir ${what}`);
  return null;
}

// Por qué no puede ni empezar la meta: la estación que le falta a la vista, si es eso. Es lo que lee quien dio la orden.
function porQueNoMeta(K, o, m) {
  if (m.kind === "construir" && DE_OBRA.has(m.what) && o.my_fortress) return `${m.what} va en una obra y no hay ninguna abierta: marcala con plano`;
  const st = stationsOf(o), falta = new Set();
  const mirar = (item, depth = 0) => {
    if (depth > 3 || K.resources[item] || o.you.inventory?.[item]) return;
    const r = K.recipes[(K.makers[item] || [])[0]];
    if (!r) return;
    if (r.station && !st[r.station]) falta.add(r.station);
    for (const i of Object.keys(r.in || {})) mirar(i, depth + 1);
  };
  if (m.kind === "construir") for (const i of Object.keys(K.structures[m.what]?.cost || {})) mirar(i); else mirar(m.what);
  return falta.size ? `le falta tener cerca: ${[...falta].join(", ")}` : "no encuentra dónde o con qué hacerlo";
}
// El último trabajo que falló y por qué: { key, why }. Se borra cuando ese mismo trabajo sale bien. Lo lee el rey (lineasRey).
const falla = (s, key, why) => { s.falla = { key, why: String(why || "").replace(/^Tu orden larga[^:]*: ?/, "").slice(0, 90) }; };

// El próximo trabajo, recorriendo las prioridades en orden. Devuelve { act, args, why, key } o null.
// Llamarlo solo con el enano sin hacer nada. now: para los trabajos que fallaron hace poco.
export function nextJob(K, o, s, now = Date.now(), cfg = CAPATAZ_DEFAULTS) {
  for (const [k, until] of Object.entries(s.fails || {})) if (until <= now) delete s.fails[k];
  // el último trabajo terminó mal: queda de lado un rato
  if (s.last && failed(o.last_result)) { s.fails[s.last] = now + cfg.failMs; falla(s, s.last, o.last_result); if (/^explorar|buscar ruinas|regiones/.test(s.last)) s.dir = (s.dir || 0) + 1; }
  // terminó bien un trabajo de su meta: suma uno (y si llegó, la meta queda cumplida)
  else if (s.lastMeta && s.meta && /Terminaste tu /.test(String(o.last_result || ""))) { s.meta.hechos++; if (metaReady(o, s.meta, cfg)) metaDone(s); }
  else if (s.last && s.falla?.key === s.last) s.falla = null;
  s.last = null; s.lastMeta = false;
  const prio = [...(s.prio || DEFAULT_PRIO)];
  if (s.meta && !prio.includes("meta")) prio.splice(prio[0] === "comida" ? 1 : 0, 0, "meta"); // prioridades guardadas antes de las metas
  // la reserva de la casa va justo después de la comida (y la meta), salvo que el enano la haya ubicado en otro lugar: es lo que
  // salva a un herido, y cuando está completa no cuesta nada (no hay trabajo)
  if (!prio.includes("reserva")) { const i = prio.indexOf("meta") >= 0 ? prio.indexOf("meta") + 1 : prio[0] === "comida" ? 1 : 0; prio.splice(i, 0, "reserva"); }
  // la obra de la casa, después de la reserva: también en las prioridades que el rey puso antes de que existieran las obras
  if (!prio.includes("obra")) prio.splice(prio.indexOf("reserva") + 1, 0, "obra");
  if (!prio.includes("arte")) prio.splice(prio.indexOf("obra") + 1, 0, "arte"); // solo tiene trabajo el artista de la casa, cuando hay encargo
  const abajo = /piso -/.test(o.you.level || "") && fortressOf(o);
  for (const p of [...prio, "oficio", "explorar"]) {
    let j = null;
    // abajo se trabaja en obras y vetas; para su oficio de arriba, o sin nada que hacer, vuelve a la superficie de su casa
    if ((p === "oficio" || p === "explorar") && abajo && !(o.you.vocation === "excavador" && /[*%&cs]/.test((o.map?.rows || []).join("")) && p === "oficio")) { s.last = "subir"; return subir(o, "volver a la superficie"); }
    const m = SPECIFIC.exec(p);
    if (m) j = specificJob(K, o, m[1], m[2], cfg);
    else if (p === "comida") j = foodJob(K, o, cfg);
    else if (p === "encargo") j = goalJob(K, o, s, cfg);
    else if (p === "meta") {
      j = metaJob(K, o, s, cfg);
      if (!j && s.meta && metaProgress(o, s.meta) < s.meta.n) falla(s, "meta", porQueNoMeta(K, o, s.meta));
      else if (j && s.falla?.key === "meta") s.falla = null;
    }
    else if (p === "guardar") j = haulJob(K, o, cfg);
    else if (p === "reserva") for (const r of o.my_fortress?.reserves || []) { j = reserveJob(K, o, cfg, r); if (j && !s.fails[j.key]) break; } // si la primera no sale, la que sigue
    else if (p === "obra") j = obraJob(K, o, cfg);
    else if (p === "arte") j = artJob(K, o, cfg);
    else if (p === "oficio") j = tradeJob(K, o, s, cfg);
    else if (p === "explorar") j = exploreJob(o, s);
    if (j && !s.fails[j.key]) { s.last = j.key; s.lastMeta = !!j.meta; return j; }
  }
  return null;
}

// Lo que no arrancó: queda de lado un rato (si arrancó, se juzga cuando termine).
export function jobRefused(s, key, now = Date.now(), cfg = CAPATAZ_DEFAULTS, why = "") {
  if (why) falla(s, key, why);
  s.fails[key] = now + cfg.failMs;
  if (/^explorar/.test(key)) s.dir = (s.dir || 0) + 1;
  s.last = null;
}
