// Pruebas del terreno: que el generador arme paisajes distintos y que cada casilla sirva para algo.
// Corre dentro de node src/selftest.js.
import assert from "node:assert/strict";
import { World, RESOURCES, DIGGABLE, sourceTiles, TILES, LEGEND, W, H, STRIDE, DEPTHS, FLOORS, levelOfY, stairTarget, isHigh } from "./world.js";
import { CHUNK } from "./terrain.js";
import { valueOf } from "./materials.js";
import { makeTerrain, Grid, GEN_VERSION } from "./terrain.js";

// el generador: varios paisajes por mapa, el pasto ya no tapa todo y cada casilla tiene su letra en la leyenda
{
  for (const seed of [1, 42, 777]) {
    const t = makeTerrain(seed), count = {}, kinds = new Set();
    for (let y = 0; y < 256; y += 2) for (let x = 0; x < 256; x += 2) { const k = t.tile(x, x, y, 0); count[k] = (count[k] || 0) + 1; }
    for (let y = 32; y < 256; y += 64) for (let x = 32; x < 256; x += 64) kinds.add(t.biome(x, y));
    assert.ok(count.grass / (128 * 128) < 0.4, `semilla ${seed}: el pasto es ${Math.round(100 * count.grass / 16384)} % del mapa`);
    assert.ok(kinds.size >= 4, `semilla ${seed}: hay ${kinds.size} paisajes distintos en las regiones`);
    for (const k of ["loam", "gravel", "marsh"]) assert.ok(count[k], `semilla ${seed}: aparece ${k}`);
  }
  for (const [k, t] of Object.entries(TILES)) assert.ok(LEGEND[t.ch], `la leyenda explica ${k} (${t.ch})`);
  // lo que una casilla promete dar (yields) se tiene que poder juntar ahí: el pedregal decía "da stone" y gather no lo encontraba
  for (const [k, t] of Object.entries(TILES)) if (t.yields) assert.ok(DIGGABLE[k] === t.yields || Object.values(RESOURCES).some(r => sourceTiles(r).includes(k)), `${k} dice que da ${t.yields} y gather no lo saca de ahí`);
  // abajo: charcos, árboles de hongos, roca húmeda bajo el agua y magma en el fondo
  const t = makeTerrain(5), seen = new Set();
  for (const lvl of [1, 3]) for (let y = 0; y < 256; y += 2) for (let x = 0; x < 256; x += 2) seen.add(t.tile(x, x, y, lvl));
  for (const k of ["puddle", "fungus_tree", "wet_rock", "magma"]) assert.ok(seen.has(k), `bajo tierra aparece ${k}`);
  // un mundo guardado con otro generador avisa que conviene reiniciar el mapa
  const opts = { seed: 3, w: W, h: H, stride: STRIDE, levels: 4, palette: Object.keys(TILES) };
  assert.equal(Grid.fromJSON({ palette: [], chunks: {} }, opts).genChanged, 1, "un mapa sin versión es del generador 1");
  assert.equal(Grid.fromJSON({ gen: GEN_VERSION, palette: [], chunks: {} }, opts).genChanged, 0);
  const w = World.create(77);
  assert.ok(w.regions.every(r => r.kind), "cada región sabe qué paisaje es");
}

// zonas altas: ladera y cumbre sobre la montaña, con sendas que suben, nieve, hierbas, roca para cavar y fauna
{
  assert.equal(stairTarget(5, true), (DEPTHS + 1) * STRIDE + 5, "de la superficie se sube a la ladera");
  assert.equal(stairTarget((DEPTHS + 1) * STRIDE + 5, false), 5, "y de la ladera se baja a la superficie");
  assert.equal(stairTarget((DEPTHS + 2) * STRIDE + 5, true), null, "más arriba de la cumbre no hay nada");
  assert.equal(stairTarget(STRIDE + 5, true), 5, "bajo tierra todo sigue igual");
  const w = World.create(11);
  for (let cy = 0; cy < H / CHUNK; cy++) for (let cx = 0; cx < W / CHUNK; cx++) { w.grid.chunk(cx, cy); w.grid.chunk(cx, cy + (DEPTHS + 1) * STRIDE / CHUNK); }
  const sendas = Object.entries(w.structures).filter(([, s]) => s.type === "stairs_up" && s.by === "la montaña").map(([k]) => k.split(",").map(Number)).filter(([, y]) => levelOfY(y) === 0);
  assert.ok(sendas.length >= 3, `hay sendas que suben a la montaña (${sendas.length})`);
  const [sx, sy] = sendas[0], up = stairTarget(sy, true);
  assert.equal(w.structureAt(sx, up)?.type, "stairs", "arriba de la senda hay una bajada");
  assert.ok(Object.entries(w.structures).some(([k, s]) => s.type === "stairs" && levelOfY(+k.split(",")[1]) === DEPTHS + 2), "y desde la ladera hay sendas a la cumbre");
  const seen = {};
  for (const lvl of [DEPTHS + 1, DEPTHS + 2]) for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const t = w.tile(x, lvl * STRIDE + y); seen[t] = (seen[t] || 0) + 1; }
  for (const k of ["sky", "alpine_grass", "herb", "snow", "rock", "tree"]) assert.ok(seen[k], `en la montaña hay ${k}`);
  // un enano sube por la senda: ve más lejos y tiene más frío
  const A = w.agents[w.join("Alpa", "").id];
  A.x = sx; A.y = sy;
  const below = w.observe(A), tBelow = w.tempAt(A.x, A.y);
  let r = w.act(A, "use_stairs", {});
  assert.ok(r.ok && isHigh(levelOfY(A.y)), r.message);
  assert.match(r.message, /ladera/);
  const above = w.observe(A);
  assert.ok(above.map.rows.length > below.map.rows.length, "desde la ladera se ve más lejos");
  assert.ok(w.tempAt(A.x, A.y) < tBelow, "en la ladera hace más frío");
  assert.ok(JSON.stringify({ ...above, map: { ...above.map, legend: undefined } }).length <= 6000, "lo que percibe en la ladera entra en el tope");
  r = w.act(A, "use_stairs", {}); // de vuelta abajo
  assert.ok(r.ok && levelOfY(A.y) === 0, r.message);
  // en la montaña se cava: la roca de adentro deja un túnel
  const B = w.agents[w.join("Bruna", "").id];
  B.inventory.pickaxe = 1;
  const L = (DEPTHS + 1) * STRIDE;
  let spot = null;
  for (let y = L; y < L + H && !spot; y++) for (let x = 1; x < W - 1 && !spot; x++) if (w.tile(x, y) === "rock" && w.passable(x + 1, y)) spot = { x, y };
  assert.ok(spot, "en la ladera hay roca al lado de suelo firme");
  B.x = spot.x + 1; B.y = spot.y;
  r = w.act(B, "dig", { x: spot.x, y: spot.y }); assert.ok(r.ok, r.message);
  for (let i = 0; i < 20 && B.task; i++) { B.hunger = 0; B.energy = 100; w.step(); }
  assert.equal(w.tile(spot.x, spot.y), "tunnel", "cavar en la montaña deja un túnel");
  // las hierbas de altura dan el doble de ungüento que las bayas
  B.inventory.herb = 2; B.inventory.water = 1;
  w.structures[w.key(B.x, B.y - 1)] = { type: "campfire", by: "t", hp: 20 };
  r = w.act(B, "craft", { recipe: "herb_salve" }); assert.ok(r.ok, r.message);
  for (let i = 0; i < 10 && B.task; i++) { B.hunger = 0; B.energy = 100; w.step(); }
  assert.equal(B.inventory.salve, 2, "dos hierbas dan dos ungüentos");
  // las criaturas de pradera y de cumbre también usan la senda
  const sp = w.species.findIndex(s => s.habitat === "cumbre");
  assert.ok(sp >= 0, "hay especies de cumbre");
  const c = w.spawnCreature(sp, sx, up);
  for (let i = 0; i < 40 && levelOfY(c.y) !== 0; i++) { c.x = sx; c.y = up; w.creatureStairs(c, 1); }
  assert.equal(levelOfY(c.y), 0, "una criatura de cumbre baja por la senda");
  const cave = w.species.findIndex(s => s.habitat === "caverna");
  const d = w.spawnCreature(cave, sx, sy);
  assert.equal(w.creatureStairs(d, 1), false, "las de las cuevas no suben a la montaña");
  assert.equal(w.grid.levels, FLOORS);
}

// suelo, agua, pozo, pesca y pasto: cada diferencia cambia algo que el enano puede medir
{
  const w = World.create(21), s = w.spawn;
  const A = w.agents[w.join("Ceba", "").id];
  const clear = (x0, y0, x1, y1, t = "grass") => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { w.setTile(x, y, t); delete w.structures[w.key(x, y)]; } };
  clear(s.x - 8, s.y - 8, s.x + 8, s.y + 8);
  A.x = s.x; A.y = s.y;
  // la tierra negra rinde más que la arena
  w.setTile(s.x + 1, s.y, "loam"); w.setTile(s.x - 1, s.y, "sand");
  for (const x of [s.x + 1, s.x - 1]) w.structures[w.key(x, s.y)] = { type: "plot", by: "t", hp: 10, crop: "tuber", progress: 0 };
  w.growPlots({ grow: 1 });
  const loam = w.structureAt(s.x + 1, s.y).progress, sand = w.structureAt(s.x - 1, s.y).progress;
  assert.ok(loam > sand * 2.5, `la tierra negra (${loam.toFixed(4)}) rinde casi el triple que la arena (${sand.toFixed(4)})`);
  delete w.structures[w.key(s.x + 1, s.y)].crop; w.structures[w.key(s.x + 1, s.y)].progress = 0;
  A.inventory = { tuber_seed: 1 };
  let r = w.act(A, "plant", { crop: "tuber" });
  assert.match(r.message, /tierra negra rinde más/, "al sembrar se dice por qué rinde distinto");
  assert.equal(w.terrainStats.siembra.loam, 1, "se mide dónde se siembra");
  // el agua de charco enferma seguido y hervida queda limpia
  w.setTile(s.x + 3, s.y + 3, "puddle");
  A.inventory = {}; r = w.act(A, "gather", { resource: "dirty_water" }); assert.ok(r.ok, r.message);
  for (let i = 0; i < 20 && A.task; i++) { A.hunger = 0; A.energy = 100; w.step(); }
  assert.equal(A.inventory.dirty_water, 1, "del charco sale agua sucia");
  const rnd0 = Math.random; Math.random = () => 0.1;
  r = w.act(A, "eat", { item: "dirty_water" }); Math.random = rnd0;
  assert.ok(A.sick?.id === "fiebre", "el agua de charco dio fiebre");
  assert.equal(w.terrainStats.fiebre.charco, 1, "y se cuenta la causa");
  A.sick = null; A.inventory = { dirty_water: 2 }; A.x = s.x; A.y = s.y;
  w.structures[w.key(s.x, s.y - 1)] = { type: "campfire", by: "t", hp: 20 };
  r = w.act(A, "craft", { recipe: "boil_water" }); assert.ok(r.ok, r.message);
  for (let i = 0; i < 10 && A.task; i++) { A.hunger = 0; A.energy = 100; w.step(); }
  assert.equal(A.inventory.water, 2, "hervida en el fogón queda agua limpia");
  // el pozo: solo donde hay agua cerca, y después da agua sin ir al río
  A.inventory = { stone: 8, plank: 2 };
  assert.match(w.act(A, "build", { structure: "well", x: s.x - 6, y: s.y - 6 }).message, /necesita agua/);
  r = w.act(A, "build", { structure: "well", x: s.x + 4, y: s.y + 4 }); assert.ok(r.ok, r.message);
  for (let i = 0; i < 40 && A.task; i++) { A.hunger = 0; A.energy = 100; w.step(); }
  assert.equal(w.structureAt(s.x + 4, s.y + 4)?.type, "well");
  w.setTile(s.x + 3, s.y + 3, "grass"); // ya no hace falta el charco: el pozo está hecho
  A.inventory = {}; r = w.act(A, "gather", { resource: "water" }); assert.ok(r.ok, r.message);
  for (let i = 0; i < 20 && A.task; i++) { A.hunger = 0; A.energy = 100; w.step(); }
  assert.equal(A.inventory.water, 1, "el pozo da agua");
  assert.equal(w.terrainStats.pozo.agua, 1);
  // pesca: del agua salen peces, y se pudren rápido
  clear(s.x + 6, s.y - 2, s.x + 8, s.y + 2, "water");
  A.inventory = {}; r = w.act(A, "gather", { resource: "fish" }); assert.ok(r.ok, r.message);
  for (let i = 0; i < 20 && A.task; i++) { A.hunger = 0; A.energy = 100; w.step(); }
  assert.equal(A.inventory.fish, 2, "pescó (dos peces por vez)");
  assert.ok(w.terrainStats.pesca, "se mide dónde se pesca");
  // pasto: un corral rodeado de pasto da el doble que uno en el pedregal
  const c = { home: { x: s.x, y: s.y } };
  assert.ok(w.grazes(c), "corral sobre pasto");
  clear(s.x - 2, s.y - 2, s.x + 2, s.y + 2, "gravel");
  assert.ok(!w.grazes(c), "corral sobre pedregal: no pastan");
  // la piedra suelta del pedregal se junta sin pico: es lo que promete la leyenda, y con eso levanta muros una casa lejos de la roca
  A.x = s.x; A.y = s.y; A.task = null; A.inventory = {};
  const antes = A.inventory.stone || 0;
  assert.ok(w.act(A, "gather", { resource: "stone" }).ok, "hay piedra en el pedregal");
  const g = { x: A.task.tx, y: A.task.ty };
  assert.equal(w.tile(g.x, g.y), "gravel");
  for (let i = 0; i < 12 && A.task; i++) { A.hunger = 0; A.energy = 100; w.step(); }
  assert.equal(A.inventory.stone, antes + 1, "da stone sin pico");
  assert.equal(w.tile(g.x, g.y), "dirt", "y el pedregal queda pelado por un tiempo");
}

// regiones, pantano, árbol de hongos, roca húmeda y magma
{
  const w = World.create(31), s = w.spawn;
  const A = w.agents[w.join("Dora", "").id];
  const clear = (x0, y0, x1, y1, t = "grass") => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { w.setTile(x, y, t); delete w.structures[w.key(x, y)]; } };
  const finish = (a, n = 40) => { for (let i = 0; i < n && a.task; i++) { a.hunger = 0; a.energy = Math.max(a.energy, 50); w.step(); } };
  // la región dice qué da, y el paisaje acelera ese trabajo
  const r0 = w.regionOf(s.x, s.y);
  const forest = w.regions.find(r => r.kind === "bosque") || r0;
  forest.kind = "bosque";
  A.x = forest.x0 + 5; A.y = forest.y0 + 5;
  assert.match(w.observe(A).you.region, /leña ×1.3/, "la región dice para qué sirve");
  assert.ok(w.workRate(A, { type: "gather", resource: "wood" }) > w.workRate(A, { type: "gather", resource: "berries" }) * 1.25, "en el bosque se junta leña más rápido");
  // el barro del pantano frena: un paso cada dos ticks
  A.x = s.x; A.y = s.y; clear(s.x - 6, s.y - 2, s.x + 6, s.y + 2, "marsh");
  w.act(A, "move_to", { x: s.x + 6, y: s.y });
  for (let i = 0; i < 6; i++) w.step();
  assert.ok(A.x - s.x <= 4, `en el pantano camina lento (${A.x - s.x} pasos en 6 ticks)`);
  // la turba del pantano se hace carbón en el horno
  A.task = null; A.inventory = { peat: 2 }; w.structures[w.key(A.x, A.y + 1)] = { type: "kiln", by: "t", hp: 50 };
  let r = w.act(A, "craft", { recipe: "peat_charcoal" }); assert.ok(r.ok, r.message); finish(A);
  assert.equal(A.inventory.charcoal, 1, "la turba da carbón");
  // dormir afuera en una región de pantano da fiebre
  r0.kind = "pantano"; A.x = s.x; A.y = s.y; A.energy = 99.9; A.sick = null;
  const rnd0 = Math.random; Math.random = () => 0.01;
  w.act(A, "sleep", {}); w.advanceTask(A); Math.random = rnd0;
  assert.equal(A.sick?.id, "fiebre", A.lastResult);
  assert.equal(w.terrainStats.fiebre.pantano, 1);
  A.sick = null;
  // abajo: el árbol de hongos da leña y vuelve a crecer; la roca húmeda deja un charco; el magma ahorra carbón
  const L1 = STRIDE, L3 = DEPTHS * STRIDE;
  const B = w.agents[w.join("Enzo", "").id];
  B.inventory = { pickaxe: 1 };
  clear(10, L1 + 10, 20, L1 + 14, "cave"); w.setTile(15, L1 + 10, "fungus_tree"); w.setTile(16, L1 + 14, "wet_rock");
  B.x = 15; B.y = L1 + 12;
  r = w.act(B, "gather", { resource: "wood" }); assert.ok(r.ok, r.message); finish(B);
  assert.equal(B.inventory.wood, 1, "el árbol de hongos da leña");
  assert.ok(w.regrow.some(g => g.x === 15 && g.y === L1 + 10 && g.tile === "fungus_tree"), "y vuelve a crecer");
  B.x = 16; B.y = L1 + 13;
  r = w.act(B, "dig", { x: 16, y: L1 + 14 }); assert.ok(r.ok, r.message); finish(B);
  assert.equal(w.tile(16, L1 + 14), "puddle", B.lastResult);
  assert.match(B.lastResult, /roca húmeda/, "se dice por qué quedó un charco");
  clear(10, L3 + 10, 20, L3 + 14, "cave"); w.setTile(12, L3 + 10, "magma");
  B.x = 13; B.y = L3 + 12; w.structures[w.key(13, L3 + 11)] = { type: "forge", by: "t", hp: 50 };
  assert.ok(w.tempAt(13, L3 + 12) >= w.tempAt(19, L3 + 14) + 10, "al lado del magma hace calor");
  B.inventory = { ore: 2 };
  r = w.act(B, "craft", { recipe: "ingot" }); assert.ok(r.ok, r.message); assert.match(r.message, /no gastás carbón/); finish(B);
  assert.equal(B.inventory.ingot, 1, "con el magma al lado se funde sin carbón");
  assert.equal(w.terrainStats.magma["sin carbón"], 1);
}

// ruinas que se desarman, reliquias que sirven, kit de herramientas y ventana mirador
{
  const w = World.create(41), s = w.spawn;
  const A = w.agents[w.join("Fito", "").id];
  const finish = (a, n = 40) => { for (let i = 0; i < n && a.task; i++) { a.hunger = 0; a.energy = 100; w.step(); } };
  for (let y = s.y - 6; y <= s.y + 6; y++) for (let x = s.x - 6; x <= s.x + 6; x++) { w.setTile(x, y, "grass"); delete w.structures[w.key(x, y)]; }
  w.structures[w.key(s.x + 1, s.y)] = { type: "ruin", by: "los antiguos", name: "Ruinas de Prueba", relic: { item: "mapa_de_prueba", title: "el Mapa de Prueba", desc: "un mapa." }, looted: false, hp: 9999 };
  A.x = s.x; A.y = s.y;
  let r = w.act(A, "search", {}); assert.ok(r.ok, r.message); finish(A);
  assert.equal(A.inventory.mapa_de_prueba, 1);
  assert.match(A.lastResult, /caverna oculta en \(\d+,\d+\)/, "el mapa marca una caverna");
  assert.match(A.lastResult, /desarmar/, "y se avisa que las ruinas se pueden desarmar");
  r = w.act(A, "search", {}); assert.ok(r.ok, r.message); finish(A);
  assert.ok(A.inventory.stone >= 4 && A.inventory.plank >= 2, "las ruinas revisadas dan piedra y tablas");
  assert.ok(!w.act(A, "search", {}).ok, "y se desarman una sola vez");
  assert.equal(valueOf("copa_de_prueba"), 40, "las reliquias se venden caro");
  // el martillo antiguo y el kit aceleran el taller; el libro, lo que se aprende; la campana, lo que se ve
  const job = { type: "craft", recipe: "plank" }, base = w.workRate(A, job);
  A.inventory.tools_kit = 1;
  assert.ok(w.workRate(A, job) > base * 1.15, "con el kit de herramientas se fabrica más rápido");
  A.inventory.martillo_de_prueba = 1;
  assert.ok(w.workRate(A, job) > base * 1.4, "y con el martillo antiguo, más todavía");
  const sight = w.observe(A).map.rows.length;
  A.inventory.campana_de_prueba = 1;
  assert.equal(w.observe(A).map.rows.length, sight + 4, "con la campana se ve 2 casillas más");
  delete A.inventory.campana_de_prueba;
  w.structures[w.key(A.x, A.y - 1)] = { type: "window", by: "t", hp: 25 };
  assert.equal(w.observe(A).map.rows.length, sight + 8, "al lado de una ventana se ve 4 casillas más");
}

// Lo que el enano lee del terreno y lo que hacen el piloto y el capataz con eso
{
  const { foodsOf, foodToGather } = await import("../agents/piloto.js");
  const { freeSpot } = await import("../agents/capataz.js");
  const { FOOD } = await import("./world.js");
  assert.deepEqual(foodsOf({ dirty_water: 3, berries: 1 }, FOOD), ["berries"], "el agua de charco no se come sola");
  assert.ok(!foodsOf({ dirty_water: 3 }, FOOD).includes("dirty_water"), "ni aunque no haya otra cosa");
  const o = rows => ({ you: { x: 2, y: 2, level: "superficie" }, map: { top_left: { x: 0, y: 0 }, rows } });
  assert.equal(foodToGather(o(["..~..", ".....", ".....", ".....", "....."])), "fish", "sin bayas ni hongos a la vista y con agua: pesca");
  assert.equal(foodToGather(o(["..~.b", ".....", ".....", ".....", "....."])), "berries", "con bayas a la vista, bayas");
  const spot = freeSpot(o([".....", ".....", ".....", ".....", "....;"]), { x: 2, y: 2 }, 6, [], false, true);
  assert.deepEqual(spot, { x: 4, y: 4 }, "la huerta busca la tierra negra que se vea");
  assert.notDeepEqual(freeSpot(o([".....", ".....", ".....", ".....", "....;"]), { x: 2, y: 2 }, 6, [], true, false), { x: 4, y: 4 }, "lo demás no");
  // en la cumbre, con campana y al lado de una ventana, lo que percibe sigue bajo el tope (6000) y se lee la región y el suelo
  const w = World.create(61);
  const A = w.agents[w.join("Alto", "").id];
  let at = null;
  for (let y = FLOORS - 1; y >= 0 && !at; y--) if (isHigh(y)) {
    const b = y * STRIDE;
    for (let i = 0; i < 40000 && !at; i++) { const x = (i * 7919) % W, yy = b + ((i * 104729) % H); if (w.passable(x, yy)) at = { x, y: yy }; }
  }
  assert.ok(at, "hay donde pararse arriba");
  A.x = at.x; A.y = at.y; A.inventory.campana_de_prueba = 1; A.inventory.libro_de_prueba = 1;
  w.structures[w.key(A.x + 1, A.y)] = { type: "window", by: "t", hp: 25 };
  const ob = w.observe(A); delete ob.map.legend;
  assert.ok(JSON.stringify(ob).length <= 6000, `arriba lo que percibe pesa ${JSON.stringify(ob).length}`);
  const B = w.agents[w.join("Llano", "").id];
  const s = w.spawn; B.x = s.x; B.y = s.y; w.setTile(s.x + 1, s.y, "loam");
  assert.match(w.observe(B).you.ground, /tierra negra/, "al lado de la tierra negra se le avisa");
}

// caminar al lugar donde ya estás no deja al enano trabado (antes se quedaba con una caminata sin pasos y moría de hambre)
{
  const w = World.create(51);
  const a = w.agents[w.join("Quieto", "", {}).id];
  const r = w.act(a, "move_to", { x: a.x, y: a.y });
  assert.ok(r.ok && !a.task, "sin pasos no queda tarea");
  a.task = { type: "move", path: [], label: "caminar" }; // como en un guardado viejo
  w.step();
  assert.equal(a.task, null, "una caminata vacía termina sola");
}

console.log("Terreno bien ✔");
