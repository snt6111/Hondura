// Para qué sirve cada objeto, donde lo lee el enano (regla de función, CLAUDE.md).
// La comida, las armas, las armaduras, los cascos y los escudos ya dicen para qué sirven con sus números
// (FOOD y las tablas de combat.js), y lo que solo es material se ve en las recetas. Acá va lo demás: lo que tiene
// un efecto propio o se usa de otra forma que como ingrediente. Va a los enanos en su parte fija (agents/catalogo.js)
// y a cualquier agente en /api/rules (items). src/selftest.js exige que ningún objeto quede sin un "para qué".
// Sin llamadas al modelo: son reglas del mundo.

export const ITEM_USE = {
  // herramientas: además de pelear, sirven para trabajar, y se gastan (src/market.js, TOOL_LIFE)
  axe: "tala el doble de rápido; se rompe a los 60 usos",
  pickaxe: "hace falta para vetas; piedra al doble; se rompe a los 60 usos",
  spear: "pesca el doble de rápido; va en la trampa",
  bolt: "munición de crossbow",
  // curar (treat)
  bandage: "treat: cortes",
  splint: "treat: fracturas",
  salve: "treat: infecciones y enfermedad",
  // llevados encima o guardados
  bone_charm: "encima: cada golpe te saca 1 menos",
  tools_kit: "encima: fabricás y construís ×1.2",
  jar: "encima o en el cofre: la comida se pudre la mitad",
  barrel: "dentro de un cofre: ahí no se pudre nada",
  warm_clothes: "encima: no pasás frío (menos hambre y gripe)",
  fur_coat: "encima: abriga igual que warm_clothes",
  // comercio, pedidos y prestigio
  coin: "dinero del mercado (market); se hace con silver",
  figurine: "el cabecilla la pide; los mercaderes del llano la pagan entero",
  jewel: "vale 90 guardada; el cabecilla la pide; los mercaderes del llano la pagan entero",
  trophy: "para trophy_hall; guardado vale 30",
  dirty_water: "da fiebre: hervila (boil_water) o usá un pozo",
  // semillas (plant sobre una parcela)
  berry_seed: "plant berry_bush",
  tuber_seed: "plant tuber",
  flax_seed: "plant flax",
  spores: "plant mushroom bajo tierra",
};

// Lo que hace efecto mientras el enano lo lleva encima. Lo que esté acá no se debería guardar en un cofre sin pensarlo.
export const CARRIED = ["bone_charm", "tools_kit", "jar", "warm_clothes", "fur_coat", "axe", "pickaxe", "spear"];
// Lo que el capataz no lleva al cofre: lo que hace efecto encima, más lo que se usa desde el inventario
// (monedas para el mercado, munición, lo de curar y las semillas). Las armas, armaduras, cascos y escudos
// el capataz los saca de las tablas de combate. Va en /api/rules (carry), no en el prompt: no gasta en IA.
export const KEEP_ON = [...CARRIED, "coin", "bolt", "bandage", "splint", "salve", "berry_seed", "tuber_seed", "flax_seed", "spores"];

// De dónde sale lo que no tiene receta ni casilla propia.
export const FROM_CREATURES = ["meat", "hide", "bone", "fur", "scales", "shell", "quills", "horn", "feathers", "trophy"];
export const FROM_ANIMALS = ["wool", "milk", "egg"];

// Cómo se consigue un objeto, en pocas palabras, para el mensaje de "te falta".
// recipes y resources: las tablas del mundo; crops y seeds: los cultivos y las semillas silvestres (farming.js).
export function howToGet(item, { recipes = {}, resources = {}, crops = {}, seeds = {} } = {}) {
  const r = Object.entries(recipes).find(([, x]) => x.out?.[item]);
  if (r) return `craft ${r[0]}${r[1].station ? ` junto a ${r[1].station}` : ""}`;
  if (resources[item]) return `gather ${item}`;
  if (Object.values(crops).some(c => c.yield?.[item])) return "cosechá una parcela (plant)";
  const wild = Object.entries(seeds).filter(([, list]) => list.some(([s]) => s === item)).map(([res]) => res);
  if (wild.length) return `sale a veces al juntar ${wild.join(" o ")}`;
  if (FROM_CREATURES.includes(item)) return "lo dejan las criaturas al morir";
  if (FROM_ANIMALS.includes(item)) return "lo dan los animales domados";
  return null;
}
