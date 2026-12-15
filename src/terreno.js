// Para qué sirve cada terreno. El generador (terrain.js) decide qué casilla va dónde; acá están las reglas
// que hacen que esa diferencia le importe a un enano: dónde rinde la huerta, qué agua enferma, qué región
// ayuda a qué trabajo. Todo lo que dice un "para qué" acá tiene que ser cierto en world.js.

// Nombre de cada paisaje en las regiones ("Vegas de Brunda").
export const REGION_NAMES = {
  laguna: "Lagunas", cumbre: "Cumbres", pantano: "Pantanos", vega: "Vegas", bosque: "Bosque",
  pradera: "Praderas", matorral: "Matorrales", salinas: "Salinas", costa: "Costas",
};

// Cuánto rinde una huerta según el suelo que tiene abajo (multiplica lo que crece por día).
export const FERTILITY = { loam: 1.4, grass: 1, dirt: 1, alpine_grass: 0.9, marsh: 0.8, gravel: 0.7, sand: 0.5 };
export const fertility = tile => FERTILITY[tile] ?? 1;
// Un corral rodeado de pasto (5 casillas o más a 2 de distancia) hace que los animales den el doble.
export const PASTURE = ["grass", "alpine_grass", "loam"];
export const PASTURE_MIN = 5;
// Un pozo saca agua limpia si tiene agua cerca, aunque sea un charco, pantano, roca húmeda o nieve.
export const WELL_SOURCES = ["water", "puddle", "marsh", "wet_rock", "snow"];
export const WELL_RANGE = 3;
// El agua de charco o de pantano enferma seguido; hervida en el fogón queda limpia.
export const DIRTY_WATER_FEVER = 0.25;

// Lo que da cada región según su paisaje. "work" acelera esos trabajos ahí adentro (solo en la superficie);
// "says" es lo que lee el enano junto al nombre de la región, para que sepa a qué ir a cada lado.
const MINING = { "gather:stone": 1.3, "gather:ore": 1.3, "gather:copper_ore": 1.3, "gather:tin_ore": 1.3, "gather:coal": 1.3 };
export const REGION_EFFECTS = {
  bosque: { work: { "gather:wood": 1.3 }, says: "leña ×1.3" },
  cumbre: { work: MINING, says: "piedra y vetas ×1.3" },
  laguna: { work: { "gather:fish": 1.5 }, says: "pesca ×1.5" },
  costa: { work: { "gather:fish": 1.3, "gather:sand": 1.3, "gather:clay": 1.3 }, says: "pesca, arena y arcilla ×1.3" },
  vega: { grow: 1.2, says: "huertas ×1.2" },
  pradera: { pasture: 3, says: "los corrales pastan con poco pasto" },
  matorral: { berries: 40, says: "las bayas vuelven antes" },
  pantano: { work: { "gather:peat": 1.3 }, fever: 0.08, says: "turba ×1.3; dormir sin cama da fiebre" },
  salinas: { work: { "gather:salt": 1.5 }, says: "sal ×1.5" },
};
export const regionEffect = r => REGION_EFFECTS[r?.kind] || null;

// Magma (piso -3): forja, fundición y horno a 2 casillas o menos del magma no gastan carbón.
export const MAGMA_STATIONS = ["forge", "smelter", "kiln"];
export const MAGMA_RANGE = 2;
export const MAGMA_HEAT = 15; // grados de más al lado del magma
export const MAGMA_BURN = 0.25; // chance de quemarse al cavar pegado al magma (y el magma entra al túnel)

// Reliquias de las ruinas: cada una sirve para algo mientras se lleva encima (y todas se venden caro).
export const RELIC_VALUE = 40;
export const RELIC_EFFECTS = {
  martillo: { work: 1.2, says: "llevándolo, fabricás y construís ×1.2" },
  libro: { xp: 1.25, says: "llevándolo, aprendés ×1.25" },
  campana: { sight: 2, says: "llevándola, ves 2 casillas más" },
  mapa: { says: "marca dónde hay una caverna oculta" },
  copa: { says: "las caravanas la pagan cara" },
  corona: { says: "las caravanas la pagan cara" },
  llave: { says: "las caravanas la pagan cara" },
};
export const relicKind = item => /^([a-z]+)_de_/.exec(item || "")?.[1] in RELIC_EFFECTS ? item.split("_de_")[0] : null;
// el mejor efecto de ese tipo entre las reliquias que lleva
export const relicBonus = (inv, key) => Object.keys(inv || {}).reduce((m, it) => inv[it] > 0 ? Math.max(m, RELIC_EFFECTS[relicKind(it)]?.[key] || 0) : m, 0);
// Kit de herramientas: llevándolo, fabricar y construir rinde ×1.2. Ventana: el que está al lado ve 4 casillas más.
export const TOOLS_KIT_WORK = 1.2;
export const WINDOW_SIGHT = 4;
// Ruinas ya revisadas: se pueden desarmar una vez para sacar piedra y tablas.
export const RUIN_SALVAGE = { stone: 4, plank: 2 };

// Lo que el enano lee en "you.ground" cuando pisa o tiene al lado algo del terreno que cambia lo que conviene
// hacer. Una sola línea, la más importante primero, y nada cuando no hay nada que decir.
export const GROUND_NOTES = [
  ["magma", "magma al lado: forja, fundición u horno acá no gastan carbón; cavar pegado quema"],
  ["puddle", "charco: su dirty_water da fiebre; hervila en el fogón (boil_water)"],
  ["wet_rock", "roca húmeda: si la cavás entra agua y queda un charco"],
  ["marsh", "pantano: se camina lento; da peat y dirty_water"],
  ["loam", "tierra negra: una huerta acá rinde ×1.4"],
  ["snow", "nieve: da water limpia"],
  ["herb", "hierbas: herb_salve da 2 salve"],
  ["fungus_tree", "árbol de hongos: wood bajo tierra, vuelve a crecer"],
  ["gravel", "pedregal: da stone sin pico; una huerta acá rinde ×0.7"],
  ["sand", "arena: una huerta acá rinde ×0.5"],
];
