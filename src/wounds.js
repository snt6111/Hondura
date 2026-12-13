// Heridas por partes del cuerpo, curación y secuelas.
// Cada golpe fuerte deja una herida en una zona; las heridas tienen efectos concretos y se curan mejor con ayuda.

export const ZONES = { cabeza: 10, torso: 40, brazos: 25, piernas: 25 }; // peso de cada zona al recibir un golpe
export const SEVERITY = ["", "leve", "seria", "grave"];
export const KINDS = {
  corte: { desc: "corte", bleeds: true, supply: "bandage" },
  golpe: { desc: "golpe", bleeds: false, supply: null },
  fractura: { desc: "hueso roto", bleeds: false, supply: "splint" },
};
// Secuelas permanentes posibles según la zona.
export const SCARS = {
  cabeza: { id: "tuerto", desc: "perdió un ojo: ve menos lejos" },
  brazos: { id: "manco", desc: "perdió una mano: no puede usar escudo y trabaja más lento" },
  piernas: { id: "rengo", desc: "quedó rengo: camina más lento" },
  torso: { id: "cicatriz", desc: "tiene una cicatriz enorme en el pecho: se cansa antes" },
};

export const MAX_WOUNDS = 6;
export const BLEED_PER_TICK = [0, 0.15, 0.3, 0.5]; // salud que se pierde por tick según la gravedad
export const HEAL_TICKS = 144; // un día de juego por punto de gravedad si está tratada; el doble si no
export const INFECTION_CHANCE = 0.3; // un corte sin tratar después de un día
export const TREAT_TICKS = 4;

function pickZone(rnd) {
  const total = Object.values(ZONES).reduce((s, w) => s + w, 0);
  let r = rnd() * total;
  for (const [z, w] of Object.entries(ZONES)) if ((r -= w) < 0) return z;
  return "torso";
}

// ¿Este golpe deja herida? Devuelve la herida nueva (o null).
export function woundFromHit(dmg, tick, rnd = Math.random) {
  if (dmg < 3 || rnd() > Math.min(0.8, (dmg - 2) / 10)) return null;
  const severity = dmg >= 10 ? 3 : dmg >= 6 ? 2 : 1;
  const kind = severity === 3 && rnd() < 0.5 ? "fractura" : rnd() < 0.55 ? "corte" : "golpe";
  return { zone: pickZone(rnd), kind, severity, bleeding: KINDS[kind].bleeds, treated: false, infected: false, tick, left: severity * HEAL_TICKS * 2 };
}

export function describeWound(w) {
  return `${w.zone}: ${KINDS[w.kind].desc} ${SEVERITY[w.severity]}${w.bleeding ? ", sangra" : ""}${w.infected ? ", infectada" : ""}${w.treated ? ", tratada" : ""}`;
}

const hasScar = (a, id) => (a.scars || []).some(s => s.id === id);
const serious = (a, zone) => (a.wounds || []).filter(w => w.zone === zone && w.severity >= 2).length;

// Efectos de las heridas y secuelas.
export function workFactor(a) {
  let f = 1 - 0.3 * serious(a, "brazos");
  if (hasScar(a, "manco")) f -= 0.2;
  return Math.max(0.4, f);
}
export function combatPenalty(a) { return 2 * (a.wounds || []).filter(w => w.zone === "brazos").length + (hasScar(a, "manco") ? 2 : 0); }
export function limps(a) { return serious(a, "piernas") > 0 || hasScar(a, "rengo"); }
export function sightPenalty(a) { return (serious(a, "cabeza") ? 2 : 0) + (hasScar(a, "tuerto") ? 2 : 0); }
export function tiresFaster(a) { return serious(a, "torso") > 0 || hasScar(a, "cicatriz"); }
export function noShield(a) { return hasScar(a, "manco"); }

// Herida más urgente para tratar: primero las que sangran, después infectadas, después las más graves sin tratar.
export function worstWound(a) {
  const ws = (a.wounds || []).filter(w => !w.treated || w.infected || w.bleeding);
  return ws.sort((p, q) => (q.bleeding - p.bleeding) || (q.infected - p.infected) || (q.severity - p.severity))[0] || null;
}

// Qué insumo hace falta para tratar esa herida (o null si alcanza con las manos).
export function supplyFor(w) { return w.infected ? "salve" : KINDS[w.kind].supply; }
