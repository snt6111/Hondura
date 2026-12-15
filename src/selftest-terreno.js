// Pruebas del terreno: que el generador arme paisajes distintos y que cada casilla sirva para algo.
// Corre dentro de node src/selftest.js.
import assert from "node:assert/strict";
import { World, TILES, LEGEND, W, H, STRIDE, DEPTHS, FLOORS, levelOfY, stairTarget, isHigh } from "./world.js";
import { CHUNK } from "./terrain.js";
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

console.log("Terreno bien ✔");
