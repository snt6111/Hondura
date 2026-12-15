import { QUALITY, QUALITY_ARMOR } from "./materials.js";

// Armas, escudos y protecciones. Cada arma pertenece a una familia con su propia habilidad
// y su ventaja o desventaja según cómo es la criatura (cubierta, cuerpo, tamaño).

// dmg: daño base. hands: 2 = no se puede usar escudo. range + ammo: arma a distancia (gasta 1 munición por tiro).
export const WEAPONS = {
  axe: { dmg: 4, family: "filo", hands: 1 },
  battle_axe: { dmg: 11, family: "filo", hands: 1 },
  steel_axe: { dmg: 15, family: "filo", hands: 1 },
  spear: { dmg: 7, family: "punta", hands: 1 },
  iron_spear: { dmg: 12, family: "punta", hands: 1 },
  bronze_spear: { dmg: 9, family: "punta", hands: 1 },
  steel_spear: { dmg: 16, family: "punta", hands: 1 },
  club: { dmg: 6, family: "golpe", hands: 1 },
  pickaxe: { dmg: 4, family: "golpe", hands: 2 },
  war_hammer: { dmg: 13, family: "golpe", hands: 2 },
  steel_hammer: { dmg: 17, family: "golpe", hands: 2 },
  sling: { dmg: 4, family: "distancia", hands: 1, range: 5, ammo: "stone" },
  crossbow: { dmg: 10, family: "distancia", hands: 2, range: 6, ammo: "bolt" },
};

export const FAMILIES = {
  filo: "corta: mucho mejor contra pelaje, piel blanda o musgo; rebota en caparazones",
  punta: "pincha: pega más fuerte contra criaturas grandes y enormes",
  golpe: "aplasta: atraviesa casi toda la cubierta (ideal contra caparazones y escamas); rinde poco contra masas gelatinosas",
  distancia: "tira desde lejos sin recibir púas; gasta munición; rinde menos si la criatura ya está encima",
};

// block: probabilidad base de parar un golpe entero. armor: lo que resta al daño cuando no para.
export const SHIELDS = { wood_shield: { block: 0.15, armor: 1 }, shell_shield: { block: 0.2, armor: 2 }, iron_shield: { block: 0.25, armor: 2 } };
export const ARMORS = { steel_armor: 9, iron_armor: 6, scale_armor: 5, leather_armor: 4, hide_armor: 3 };
export const HELMETS = { iron_helm: 2, horn_helm: 2, hide_cap: 1 };

export const BLOCK_PER_LEVEL = 0.05;
export const MAX_BLOCK = 0.6;

const bestOf = (inv, table, score) => Object.keys(table).filter(k => inv[k]).sort((p, q) => score(table[q]) - score(table[p]))[0] || null;

// Arma que usa de verdad: la elegida con equip si la tiene (y tiene munición), si no la mejor de cuerpo a cuerpo.
export function weaponOf(a) {
  const inv = a.inventory;
  const chosen = a.equip?.weapon;
  if (chosen && inv[chosen] && WEAPONS[chosen] && (!WEAPONS[chosen].ammo || inv[WEAPONS[chosen].ammo])) return chosen;
  const melee = Object.fromEntries(Object.entries(WEAPONS).filter(([, w]) => !w.range));
  return bestOf(inv, melee, w => w.dmg);
}

export function shieldOf(a) {
  const w = WEAPONS[weaponOf(a)];
  if (w?.hands === 2 || a.equip?.shield === "none" || (a.scars || []).some(x => x.id === "manco")) return null;
  const chosen = a.equip?.shield;
  if (chosen && a.inventory[chosen] && SHIELDS[chosen]) return chosen;
  return bestOf(a.inventory, SHIELDS, s => s.block);
}

export function armorValue(a) {
  const body = bestOf(a.inventory, ARMORS, v => v);
  const head = bestOf(a.inventory, HELMETS, v => v);
  const q = it => QUALITY_ARMOR[a.quality?.[it]] || 0;
  return (ARMORS[body] || 0) + (HELMETS[head] || 0) + (body ? q(body) : 0) + (head ? q(head) : 0);
}

// Familia de pelea de un habitante: la de su arma; sin arma pelea a golpes de puño.
export function familyOf(a) { return WEAPONS[weaponOf(a)]?.family || "golpe"; }

// Ventaja de una familia contra una especie. mult multiplica el daño; defMult cuánto de la cubierta cuenta; flat suma.
export function edge(family, s, adjacent = true) {
  const body = s.traits[0], size = s.traits[1];
  let mult = 1, defMult = 1, flat = 0;
  if (family === "filo") { if (s.def <= 1) mult = 1.5; else if (s.def >= 4) mult = 0.5; }
  if (family === "golpe") { defMult = 0.25; if (body === "jelly") mult = 0.6; }
  if (family === "punta" && (size === "grande" || size === "enorme")) flat = 3;
  if (family === "distancia" && adjacent) mult = 0.6;
  return { mult, defMult, flat };
}

// Pista corta para el agente: qué familias convienen contra esta criatura.
export function weaponHint(s) {
  const score = f => { const e = edge(f, s, f !== "distancia" ? true : false); return (10 + e.flat - s.def * e.defMult) * e.mult; };
  const ranked = Object.keys(FAMILIES).map(f => [f, score(f)]).sort((p, q) => q[1] - p[1]);
  const top = ranked[0][1];
  const good = ranked.filter(([, v]) => v >= top * 0.9).map(([f]) => f);
  const bad = ranked.filter(([, v]) => v <= top * 0.6).map(([f]) => f);
  return `conviene: ${good.join(", ")}${bad.length ? `; evitá: ${bad.join(", ")}` : ""}${s.thorns ? "; tiene púas: de cerca lastima" : ""}`;
}

export function describeEquipment(a) {
  const w = weaponOf(a), sh = shieldOf(a);
  const wd = WEAPONS[w];
  return {
    weapon: w ? `${w} (${wd.family}${a.quality?.[w] ? `, ${QUALITY[a.quality[w]]}` : ""}${wd.ammo ? `, munición ${wd.ammo}: ${a.inventory[wd.ammo] || 0}` : ""})` : "puños (golpe)",
    shield: sh || null,
    armor: armorValue(a),
  };
}
