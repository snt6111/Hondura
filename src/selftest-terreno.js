// Pruebas del terreno: que el generador arme paisajes distintos y que cada casilla sirva para algo.
// Corre dentro de node src/selftest.js.
import assert from "node:assert/strict";
import { World, TILES, LEGEND, W, H, STRIDE } from "./world.js";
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

console.log("Terreno bien ✔");
