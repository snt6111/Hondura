// Narrador de eventos y pedidos del cabecilla: un director en código que reparte sucesos según cómo va cada
// fortaleza (más duro si va bien, más calmo si va mal), y la historia previa del mundo. Sin llamadas al modelo.

export const EVENT_CHANCE = 0.2;        // chance por día de que el director haga algo (desde el día 3)
export const COLD_SNAP_DAYS = 2, COLD_SNAP_DROP = 12;
export const REQUEST_EVERY = 5, REQUEST_DAYS = 4, REQUEST_HONOR = 10;

// Qué tan bien va una fortaleza, de 0 a 1: ánimo de los suyos, prestigio y muertes recientes.
export function howWell({ mood, prestige, deaths }) {
  return Math.max(0, Math.min(1, 0.5 * (mood / 100) + 0.5 * Math.min(1, prestige / 300) - 0.2 * deaths));
}

// Sucesos: harsh = los duros (salen más cuando va bien).
export const EVENTS = [
  { id: "ola_de_frio", harsh: true },
  { id: "plaga", harsh: true },
  { id: "manada", harsh: true },
  { id: "juglar", harsh: false },
  { id: "buena_racha", harsh: false },
  { id: "caravana_extra", harsh: false },
];
export function pickEvent(well, rnd) {
  const harsh = rnd() < 0.2 + 0.6 * well;
  const pool = EVENTS.filter(e => e.harsh === harsh);
  return pool[Math.floor(rnd() * pool.length)].id;
}

// Lo que el cabecilla puede pedir: un objeto para guardar en un cofre del territorio o una obra para construir.
export const REQUESTS = [
  { item: "figurine", qty: 1 }, { item: "jewel", qty: 1 }, { item: "cheese", qty: 2 }, { item: "fur_coat", qty: 1 },
  { item: "bronze", qty: 3 }, { item: "brew", qty: 4 }, { item: "warm_clothes", qty: 2 },
  { build: "statue" }, { build: "banner" }, { build: "altar" }, { build: "table" },
];

// ---------- historia previa del mundo ----------
const CAUSES = ["una guerra con sus vecinos", "una peste que vació sus salas", "el hambre de tres inviernos seguidos", "una bestia que nadie pudo matar", "un derrumbe que tapó sus minas", "una crecida que se llevó todo"];
const DEEDS = ["mató a la bestia que asolaba", "abrió el primer camino hasta", "defendió sola la puerta de", "forjó la primera hacha de bronce en", "encontró la veta de plata de"];
const BEASTS = ["Gravunda", "Morneth", "Ixasca", "Brulorrum", "Sketira", "Voldagol"];
const FOLK = ["Ost", "Dun", "Kar", "Hel", "Bru", "Zag"];

// Siglos de historia armados por reglas al crear el mundo: pueblos que fundaron, guerras, héroes y caídas.
// placeName(rnd) da nombres de lugar; civs son los pueblos vivos; regions, las regiones del mapa.
export function makePrehistory(rnd, placeName, civs, regions) {
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const lost = [0, 1, 2].map(() => `los ${pick(FOLK)}${pick(["ari", "enos", "uldos", "imos"])}`); // pueblos que ya no existen
  const region = () => pick(regions)?.name || "las tierras altas";
  const out = [];
  let year = 0;
  const add = text => { out.push({ year, text }); year += 40 + Math.floor(rnd() * 70); };
  add(`${cap(lost[0])} levantaron ${placeName(rnd)}, la primera ciudad bajo la montaña, en ${region()}.`);
  add(`${cap(lost[1])} llegaron del sur y fundaron ${placeName(rnd)} en ${region()}.`);
  add(`Guerra entre ${lost[0]} y ${lost[1]} por las salinas de ${region()}.`);
  add(`${pick(BEASTS)}, una bestia enorme, arrasó ${region()}; ${lost[1]} abandonaron sus salas.`);
  for (const c of civs) add(`Nace el pueblo de ${c.name}, de ${c.desc}.`);
  add(`${placeName(rnd)} el Viejo, héroe de ${lost[0]}, ${pick(DEEDS)} ${region()}.`);
  add(`Cayó ${placeName(rnd)}, la última ciudad de ${lost[0]}, por ${pick(CAUSES)}.`);
  add(`${cap(lost[2])} se dispersaron; sus ruinas quedaron en ${region()}.`);
  if (civs.length >= 2) add(`Tratado de paz entre ${civs[0].name} y ${civs[1].name}; las caravanas vuelven a los caminos.`);
  add(`Llegan los primeros habitantes de esta era al claro donde hoy empieza todo.`);
  const last = out.at(-1).year;
  for (const e of out) e.year -= last; // la llegada de esta era es el año 0
  return { lost, events: out };
}

// Lo que cuentan unas ruinas: sale siempre igual para el mismo nombre (hash del nombre).
export function ruinLore(name, history) {
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const folk = history?.lost?.[h % 3] || "un pueblo olvidado";
  const year = -(100 + (h % 500));
  return { year, text: `${name} fueron de ${folk}; cayeron en el año ${year} por ${CAUSES[(h >> 3) % CAUSES.length]}.` };
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }
