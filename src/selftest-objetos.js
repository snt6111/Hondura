// Pruebas de la regla de función para los objetos (CLAUDE.md): cada objeto que puede tener un enano dice para qué sirve
// donde él lo lee, y el "te falta" dice cómo conseguir lo que falta. Sin red ni modelo.
import assert from "node:assert/strict";
import { World, RECIPES, RESOURCES, STRUCTURES, FOOD, WARM, CROPS } from "./world.js";
import { WEAPONS, SHIELDS, ARMORS, HELMETS } from "./combat.js";
import { COVER_DROPS } from "./materials.js";
import { ITEM_USE, CARRIED, FROM_CREATURES, FROM_ANIMALS, howToGet } from "./objetos.js";
import { rules } from "./actions.js";
import { itemsBrief, recipesBrief } from "../agents/catalogo.js";

// todo lo que puede llegar a un inventario
const items = new Set([...FROM_CREATURES, ...FROM_ANIMALS, "coin"]);
for (const r of Object.values(RECIPES)) Object.keys(r.out).forEach(k => items.add(k));
Object.keys(RESOURCES).forEach(k => items.add(k));
for (const d of Object.values(COVER_DROPS)) Object.keys(d).forEach(k => items.add(k));
for (const c of Object.values(CROPS)) { items.add(c.seed); Object.keys(c.yield).forEach(k => items.add(k)); }

// algo dice para qué sirve: comida, equipo, ITEM_USE, o es ingrediente de una receta o de una construcción
const ingredient = new Set([...Object.values(RECIPES).flatMap(r => Object.keys(r.in)), ...Object.values(STRUCTURES).flatMap(s => Object.keys(s.cost || {}))]);
const equip = new Set([...Object.keys(WEAPONS), ...Object.keys(SHIELDS), ...Object.keys(ARMORS), ...Object.keys(HELMETS), ...WARM]);
for (const k of items) assert.ok(FOOD[k] || equip.has(k) || ITEM_USE[k] || ingredient.has(k), `${k} no dice para qué sirve: ponelo en src/objetos.js (ITEM_USE)`);

// lo que hace efecto sin ser ingrediente tiene que decirlo con palabras, aunque también se use en alguna receta
for (const k of [...CARRIED, "barrel", "coin", "figurine", "jewel", "trophy", "dirty_water"]) assert.ok(ITEM_USE[k], `${k} tiene efecto pero no dice cuál`);
for (const k of Object.keys(ITEM_USE)) assert.ok(items.has(k), `ITEM_USE habla de ${k}, que no existe`);

// el enano lo lee en su parte fija
const brief = itemsBrief(rules());
for (const k of ["bone_charm", "tools_kit", "jar", "barrel", "coin"]) assert.match(brief, new RegExp(`^${k}: `, "m"), `${k} está en la lista que lee el enano`);
assert.match(brief, /martillo: llevándolo/, "las reliquias dicen qué hacen");
assert.match(recipesBrief(rules().recipes), /^bone_charm: bone 2, hide 1 @workshop$/m, "las recetas en una línea: lo que entra y la estación");

// cómo se consigue cada cosa: ningún objeto sin camino
const how = { recipes: RECIPES, resources: RESOURCES, crops: CROPS, seeds: (await import("./farming.js")).WILD_SEEDS };
for (const k of items) if (k !== "coin") assert.ok(howToGet(k, how), `no se sabe cómo conseguir ${k}`);

// "te falta" dice cómo conseguirlo
{
  const w = World.create(4242);
  const a = w.agents[w.join("Ina", "").id];
  for (const k in a.inventory) delete a.inventory[k];
  const res = w.act(a, "craft", { recipe: "plank" });
  assert.match(res.message || "", /Te falta: \d+ wood \(gather wood\)/, "el mensaje dice cómo conseguir lo que falta");
}

// se mide cuándo actúa un objeto llevado encima
{
  const w = World.create(4243);
  const a = w.agents[w.join("Ona", "").id];
  a.inventory.jar = 1; a.inventory.berries = 5;
  w.rotFood({ rot: 1 });
  assert.equal(w.terrainStats.objetos["frasco: comida a medio pudrir"], 1, "se cuenta cuando el frasco cuida la comida");
}
console.log("objetos: ok");
