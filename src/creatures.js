// Generador de criaturas: cada especie sale de combinar rasgos al azar.
// Todo el contenido (rasgos, nombres, descripciones) es propio de este juego.
import { COVER_DROPS, HORNED } from "./materials.js";

const SYL_A = ["gr", "v", "th", "k", "m", "sk", "dr", "z", "bl", "qu", "h", "n", "rr", "x", "ch", "ñ"];
const SYL_V = ["a", "o", "u", "e", "i", "au", "ae", "ui", "ó", "ú"];
const SYL_E = ["l", "m", "z", "th", "rk", "n", "sh", "g", "x", "nt", "", "", "r"];

const BODIES = [
  { id: "lizard6", desc: "reptil de seis patas", hp: 1, atk: 1, spd: 1.1 },
  { id: "worm", desc: "gusano segmentado del largo de un carro", hp: 1.4, atk: 0.8, spd: 0.6 },
  { id: "bird", desc: "ave sin plumas que corre en dos patas", hp: 0.7, atk: 0.9, spd: 1.5 },
  { id: "jelly", desc: "masa gelatinosa que se arrastra", hp: 1.6, atk: 0.6, spd: 0.5 },
  { id: "hunch", desc: "cuadrúpedo encorvado de lomo huesudo", hp: 1.2, atk: 1.1, spd: 0.9 },
  { id: "spider", desc: "araña con patas de piedra", hp: 0.9, atk: 1.2, spd: 1.2 },
  { id: "longarm", desc: "bípedo de brazos que arrastran por el suelo", hp: 1.1, atk: 1.3, spd: 0.8 },
  { id: "crab", desc: "cangrejo de tierra del tamaño de una puerta", hp: 1.3, atk: 1, spd: 0.7 },
  { id: "eel", desc: "anguila que nada en la roca blanda", hp: 0.9, atk: 1.1, spd: 1 },
  { id: "bat", desc: "bicho alado de membranas grises", hp: 0.6, atk: 0.9, spd: 1.6, flies: true },
  { id: "mole", desc: "excavador ciego de garras como palas", hp: 1.2, atk: 1, spd: 0.7, digs: true },
  { id: "otter", desc: "nadador de cuerpo largo y bigotes duros", hp: 0.9, atk: 0.9, spd: 1.2, swims: true },
];
// Cuerpos de los rebaños mansos que se pueden domar.
const HERD_BODIES = [
  { id: "grazer", desc: "cuadrúpedo de patas cortas que pasta en grupo", hp: 1.2, atk: 0.4, spd: 0.8, product: "milk" },
  { id: "fowl", desc: "ave rechoncha que no vuela y escarba la tierra", hp: 0.6, atk: 0.3, spd: 0.9, product: "egg" },
];

const SIZES = [
  { id: "diminuta", hp: 6, atk: 1, w: 3 },
  { id: "pequeña", hp: 14, atk: 2, w: 4 },
  { id: "mediana", hp: 26, atk: 4, w: 4 },
  { id: "grande", hp: 45, atk: 6, w: 2 },
  { id: "enorme", hp: 80, atk: 9, w: 1 },
];

const COVERINGS = [
  { id: "escamas", desc: "cubierta de escamas color pizarra", def: 2 },
  { id: "pelaje", desc: "de pelaje grasiento y apelmazado", def: 1 },
  { id: "piel", desc: "de piel translúcida que deja ver sus órganos", def: 0 },
  { id: "caparazon", desc: "con caparazón de cuarzo opaco", def: 4 },
  { id: "musgo", desc: "con musgo vivo creciéndole en el lomo", def: 1, regen: 0.3 },
  { id: "cuero", desc: "de cuero arrugado lleno de cicatrices", def: 2 },
  { id: "puas", desc: "cubierta de púas finas como agujas", def: 2, thorns: 1 },
];
// Cubiertas de los rebaños: la lana se esquila sin matar al animal.
const HERD_COVERINGS = [
  { id: "lana", desc: "de lana espesa y rizada", def: 1, product: "wool" },
  { id: "plumas", desc: "cubierta de plumas color ceniza", def: 0 },
  { id: "pelaje", desc: "de pelaje corto y suave", def: 1 },
];

const FEATURES = [
  { id: "glow_eyes", desc: "sus ojos brillan en la oscuridad", sense: 3 },
  { id: "iron_jaws", desc: "tiene mandíbulas que parten piedra", atk: 3, bash: true },
  { id: "cold_breath", desc: "su aliento congela el aire", atk: 2 },
  { id: "whip_tail", desc: "golpea con una cola como látigo", atk: 2 },
  { id: "venom", desc: "su mordida es venenosa", venom: 1 },
  { id: "regrow", desc: "se le cierran las heridas solas", regen: 0.5 },
  { id: "wood_eater", desc: "mastica madera con obsesión", eatsWood: true },
  { id: "many_eyes", desc: "tiene ojos por todo el cuerpo", sense: 4 },
  { id: "shy", desc: "huye de los ruidos fuertes", flee: true },
  { id: "pack", desc: "nunca anda sola", pack: true },
  { id: "silent", desc: "no hace ningún ruido al moverse", sense: 1 },
  { id: "hums", desc: "zumba una nota grave sin parar" },
  { id: "swims", desc: "cruza ríos y lagunas nadando", swims: true },
];
const CALM_FEATURES = ["shy", "hums", "silent", "many_eyes"];

const TEMPERS = [
  { id: "dócil", aggro: 0, desc: "No suele atacar si no la molestan." },
  { id: "territorial", aggro: 1, desc: "Ataca a quien se acerque demasiado." },
  { id: "hambrienta", aggro: 2, desc: "Caza activamente a los habitantes." },
  { id: "furiosa", aggro: 3, desc: "Ataca todo lo que ve, incluidas las construcciones." },
];

// Bestias únicas: una por estación, enorme e irrepetible, con nombre propio.
const BEAST_NAMES_A = ["Ur", "Grav", "Morn", "Sket", "Vold", "Tharn", "Ixa", "Brul", "Quorr", "Hesk"];
const BEAST_NAMES_B = ["agol", "unda", "emoth", "ira", "orax", "ulda", "ennith", "asca", "orrum", "ivel"];
const BEAST_EPITHETS = ["la Inmensa", "que Parte Montañas", "del Último Invierno", "Devoradora de Rebaños", "de los Siete Lomos", "la que No Duerme"];

const EPITHETS = ["de las Grietas", "Come-Antorchas", "del Fondo", "que Escucha", "de la Niebla", "Rompe-Puertas", "de Mil Pasos", "Sin Sombra", "del Musgo", "Gris"];

function pick(rnd, arr) { return arr[Math.floor(rnd() * arr.length)]; }
function pickW(rnd, arr) { const t = arr.reduce((s, a) => s + a.w, 0); let r = rnd() * t; for (const a of arr) { if ((r -= a.w) < 0) return a; } return arr[0]; }

function makeName(rnd) {
  const n = 1 + Math.floor(rnd() * 2);
  let s = "";
  for (let i = 0; i < n; i++) s += pick(rnd, SYL_A) + pick(rnd, SYL_V);
  s += pick(rnd, SYL_E);
  return s[0].toUpperCase() + s.slice(1);
}

// Una especie: el "molde" del que salen los individuos.
export function makeSpecies(rnd, habitat) {
  if (habitat === "rebaño") return makeHerd(rnd);
  const body = pick(rnd, BODIES);
  let size = pickW(rnd, SIZES);
  if (habitat === "bestia") size = SIZES.at(-1);
  if (habitat === "profundidad") { const s2 = pickW(rnd, SIZES); if (SIZES.indexOf(s2) > SIZES.indexOf(size)) size = s2; } // en lo hondo viven cosas más grandes
  const cover = pick(rnd, COVERINGS);
  const feats = [];
  while (feats.length < 1 + Math.floor(rnd() * 2)) { const f = pick(rnd, FEATURES); if (!feats.includes(f)) feats.push(f); }
  let temper = pick(rnd, TEMPERS);
  if ((habitat === "caverna" || habitat === "profundidad") && temper.aggro === 0 && rnd() < 0.6) temper = TEMPERS[2];
  if (habitat === "bestia") temper = TEMPERS[1]; // ronda su guarida y ataca a quien se acerca
  const name = habitat === "bestia" ? pick(rnd, BEAST_NAMES_A) + pick(rnd, BEAST_NAMES_B) : makeName(rnd);
  const sum = k => feats.reduce((s, f) => s + (f[k] || 0), 0) + (cover[k] || 0);
  const hp = Math.round(size.hp * body.hp);
  const atk = Math.max(1, Math.round(size.atk * body.atk + sum("atk")));
  const def = sum("def");
  const species = {
    name, habitat,
    title: `${name} ${pick(rnd, habitat === "bestia" ? BEAST_EPITHETS : EPITHETS)}`,
    description: `Criatura ${size.id}: ${body.desc}, ${cover.desc}. ${feats.map(f => cap(f.desc)).join(". ")}. ${temper.desc}`,
    traits: [body.id, size.id, ...feats.map(f => f.id), temper.id],
    hp, atk, def, speed: body.spd,
    sense: 4 + sum("sense"),
    regen: sum("regen"), venom: sum("venom"), thorns: sum("thorns"),
    aggro: temper.aggro, flees: feats.some(f => f.flee), pack: feats.some(f => f.pack),
    eatsWood: feats.some(f => f.eatsWood), bash: feats.some(f => f.bash) || temper.aggro === 3,
    ...((body.swims || feats.some(f => f.swims)) && { swims: true }), ...(body.flies && { flies: true }), ...(body.digs && { digs: true }),
    cover: cover.id,
    loot: lootFor(size.id, rnd, cover.id, body.id),
  };
  if (habitat === "bestia") {
    Object.assign(species, { unique: true, hp: hp * 3, atk: atk + 5, def: def + 2, sense: species.sense + 2, flees: false });
    species.description = `Bestia única: ${species.description}`;
    species.loot = { ...species.loot, meat: 10, trophy: 1 };
  }
  species.danger = Math.round((species.hp / 10 + species.atk + species.def) * (1 + temper.aggro / 3));
  return species;
}

// Un rebaño manso: chico, dócil, se puede domar (tame) y da algo sin matarlo (lana, leche o huevos).
function makeHerd(rnd) {
  const body = pick(rnd, HERD_BODIES);
  const cover = body.id === "fowl" ? HERD_COVERINGS[1] : pick(rnd, [HERD_COVERINGS[0], HERD_COVERINGS[2]]);
  const size = SIZES[body.id === "fowl" ? 0 : 1 + Math.floor(rnd() * 2)];
  const featId = pick(rnd, CALM_FEATURES), feat = FEATURES.find(f => f.id === featId);
  const name = makeName(rnd);
  const hp = Math.round(size.hp * body.hp), atk = Math.max(1, Math.round(size.atk * body.atk));
  const product = cover.product || body.product;
  const s = {
    name, habitat: "rebaño", title: `${name} ${pick(rnd, ["Manso", "de Corral", "del Llano", "Pastor"])}`,
    description: `Animal de rebaño ${size.id}: ${body.desc}, ${cover.desc}. ${cap(feat.desc)}. Se puede domar con comida.`,
    traits: [body.id, size.id, feat.id, "dócil"], hp, atk, def: cover.def, speed: body.spd, sense: 4 + (feat.sense || 0),
    regen: 0, venom: 0, thorns: 0, aggro: 0, flees: true, pack: true, eatsWood: false, bash: false,
    tame: true, product, cover: cover.id,
    loot: lootFor(size.id, rnd, cover.id === "lana" ? "lana" : cover.id === "plumas" ? "plumas" : "pelaje", body.id),
  };
  s.danger = 1;
  return s;
}

// Lo que deja al morir: carne y cuero siempre; huesos casi siempre desde mediana; lo de su cubierta; cuernos según el cuerpo.
export function lootFor(size, rnd, cover, body) {
  const base = { diminuta: 1, pequeña: 1, mediana: 2, grande: 3, enorme: 5 }[size];
  const loot = { meat: base, hide: Math.max(1, base - 1) };
  if (base >= 2 || rnd() < 0.4) loot.bone = base;
  if (size === "grande" || size === "enorme") loot.trophy = 1;
  return { ...loot, ...extraLoot(base, cover, body, loot) };
}

// Lo que agregan la cubierta y el cuerpo (sirve también para las especies de mundos guardados antes).
export function extraLoot(base, cover, body, loot = {}) {
  const out = {};
  for (const [k, per] of Object.entries(COVER_DROPS[cover] || {})) out[k] = (loot[k] || 0) + Math.max(1, Math.round(base * per));
  if (HORNED.includes(body) && base >= 2) out.horn = base >= 3 ? 2 : 1;
  return out;
}

export const COVER_IDS = COVERINGS.map(c => [c.id, c.desc]);

function cap(s) { return s[0].toUpperCase() + s.slice(1); }
