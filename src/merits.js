// Motivación: méritos de oficio, encargos encadenados y estima social.
//
// - Méritos: se ganan trabajando en lo que uno tiene talento (su oficio) y cumpliendo encargos.
//   Se canjean de a poco con la acción "train" para sumar experiencia en una habilidad (una vez por día de juego).
// - Encargos: cada habitante tiene uno a la vez, según su oficio. Son tareas chicas que se encadenan
//   (primero aprender lo básico, después lo más difícil). Al cumplir uno se gana fama, méritos y se destraba el siguiente.
// - Estima: cuánto lo valora la sociedad de enanos. Sale de la fama, de las habilidades y de los encargos cumplidos.
//   Da un rango visible (común, conocido, respetado…) que queda en la crónica. Más adelante puede servir para
//   que las fortalezas grandes elijan a quién aceptar.
import { LEVELS, XP_FOR, TALENT, levelOf, skillLevel } from "./skills.js";

export const MERIT_PER_JOB = 1;        // por cada trabajo terminado en una habilidad de su oficio
export const MERIT_PER_GOAL = 5;       // por cada encargo cumplido (el último de la cadena da el doble)
export const TRAIN_COOLDOWN_DAYS = 1;  // un canje por día de juego
export const TRAIN_STEPS_PER_LEVEL = 4; // cada canje suma un cuarto de lo que falta entre un nivel y el siguiente

// Costo de un canje según el nivel actual de la habilidad: cada vez más caro.
export const trainCost = level => 5 + 3 * level;
export const trainGain = level => {
  const span = (XP_FOR[level + 1] ?? XP_FOR.at(-1) + 200) - XP_FOR[level];
  return Math.round((span / TRAIN_STEPS_PER_LEVEL) * 10) / 10;
};

export const RANKS = [
  { name: "común", estima: 0 },
  { name: "conocido", estima: 10 },
  { name: "respetado", estima: 25 },
  { name: "notable", estima: 50 },
  { name: "ilustre", estima: 100 },
  { name: "legendario", estima: 200 },
];

export function estimaOf(a) {
  const skills = Object.values(a.skills || {}).reduce((s, sk) => s + levelOf(sk.xp), 0);
  return Math.round((a.renown || 0) + 2 * skills + (a.goalsDone || 0));
}

export function rankOf(a) {
  const e = estimaOf(a);
  return RANKS.filter(r => e >= r.estima).at(-1).name;
}

// "excavador competente": el oficio con el nivel de su mejor habilidad de talento.
export function titleOf(a) {
  const talents = TALENT[a.vocation] || [];
  const best = Math.max(0, ...talents.map(k => skillLevel(a, k)));
  return `${a.vocation} ${LEVELS[best]}`;
}

// ---------- encargos ----------
// Tipos de condición. "base" es lo que el habitante tenía cuando le dieron el encargo, para contar desde ahí.
//   stat:    cuánto aumentó un número de stats (dug, relics, harvested, gathered, slain, treated)
//   made:    cuántas veces fabricó una receta o construyó una estructura ("build:forge") desde el encargo
//   have:    tener en el inventario (any: cualquiera de esos objetos, sumados)
//   depth:   estar en ese piso bajo tierra o más abajo
//   regions: regiones nuevas visitadas desde el encargo
//   skill:   llegar a un nivel en una habilidad (any: en cualquiera de esas)
//   visit:   pararse al lado de una casilla (x, y)
const g = (text, cond) => ({ text, cond });

export const CHAINS = {
  excavador: [
    g("Fabricá un pico (pickaxe: 2 madera y 2 piedra).", { type: "made", key: "pickaxe", n: 1 }),
    g("Excavá 5 casillas de roca o mineral (gather stone/ore o dig).", { type: "stat", key: "dug", n: 5 }),
    g("Abrí una escalera hacia abajo (build stairs: 3 piedra y 2 tablones, sobre túnel).", { type: "made", key: "build:stairs", n: 1 }),
    g("Bajá al piso -1 por una escalera (use_stairs).", { type: "depth", n: 1 }),
    g("Juntá 3 de mineral (ore, copper_ore o tin_ore).", { type: "have", any: ["ore", "copper_ore", "tin_ore"], n: 3 }),
    g("Llegá a competente en excavacion.", { type: "skill", any: ["excavacion"], n: 2 }),
  ],
  herrero: [
    g("Juntá 6 piedras para una forja.", { type: "have", any: ["stone"], n: 6 }),
    g("Construí una forja (build forge: 6 piedra).", { type: "made", key: "build:forge", n: 1 }),
    g("Construí un horno (build kiln: 4 piedra y 2 arcilla).", { type: "made", key: "build:kiln", n: 1 }),
    g("Hacé 2 de carbón en el horno (craft charcoal).", { type: "made", key: "charcoal", n: 2 }),
    g("Fundí un lingote en la forja (craft ingot: 2 ore y 1 carbón).", { type: "made", key: "ingot", n: 1 }),
    g("Forjá una herramienta o un arma de hierro (tools_kit, iron_spear, battle_axe o iron_helm).", { type: "made", any: ["tools_kit", "iron_spear", "battle_axe", "iron_helm"], n: 1 }),
  ],
  explorador: [
    g("Revisá unas ruinas (search) y encontrá una reliquia.", { type: "stat", key: "relics", n: 1 }),
    g("Conocé 3 regiones donde nunca estuviste.", { type: "regions", n: 3 }),
    g("Bajá al piso -1 por una escalera (use_stairs).", { type: "depth", n: 1 }),
    g("Encontrá 2 reliquias más.", { type: "stat", key: "relics", n: 2 }),
    g("Llegá a diestro en exploracion.", { type: "skill", any: ["exploracion"], n: 3 }),
  ],
  constructor: [
    g("Construí una cama (build bed: 4 tablones).", { type: "made", key: "build:bed", n: 1 }),
    g("Construí un taller (build workshop: 4 tablones y 2 piedra).", { type: "made", key: "build:workshop", n: 1 }),
    g("Levantá 4 paredes (build wall: 2 piedra cada una).", { type: "made", key: "build:wall", n: 4 }),
    g("Construí un horno (build kiln: 4 piedra y 2 arcilla).", { type: "made", key: "build:kiln", n: 1 }),
    g("Abrí una escalera hacia abajo (build stairs).", { type: "made", key: "build:stairs", n: 1 }),
    g("Llegá a competente en construccion.", { type: "skill", any: ["construccion"], n: 2 }),
  ],
  recolector: [
    g("Juntá 12 cosas (bayas, madera, agua, fibra…).", { type: "stat", key: "gathered", n: 12 }),
    g("Prepará una parcela (build plot) y sembrá algo (plant).", { type: "made", key: "build:plot", n: 1 }),
    g("Cosechá una parcela (gather sobre una parcela lista).", { type: "stat", key: "harvested", n: 1 }),
    g("Cociná 2 comidas en un fogón (craft meal).", { type: "made", key: "meal", n: 2 }),
    g("Llegá a competente en agricultura.", { type: "skill", any: ["agricultura"], n: 2 }),
  ],
  cazador: [
    g("Fabricá una lanza (craft spear: 2 madera y 1 piedra).", { type: "made", key: "spear", n: 1 }),
    g("Vencé a una criatura (attack).", { type: "stat", key: "slain", n: 1 }),
    g("Hacete una armadura o casco de cuero crudo (hide_armor o hide_cap).", { type: "made", any: ["hide_armor", "hide_cap"], n: 1 }),
    g("Vencé a 3 criaturas más.", { type: "stat", key: "slain", n: 3 }),
    g("Llegá a competente en alguna familia de armas.", { type: "skill", any: ["filo", "punta", "golpe", "distancia"], n: 2 }),
  ],
  curandero: [
    g("Prepará 2 ungüentos en un fogón (craft salve: 2 bayas y 1 agua).", { type: "made", key: "salve", n: 2 }),
    g("Hacé 2 entablillados (craft splint: 1 tablón).", { type: "made", key: "splint", n: 2 }),
    g("Tratá una herida (treat).", { type: "stat", key: "treated", n: 1 }),
    g("Tratá 3 heridas más.", { type: "stat", key: "treated", n: 3 }),
    g("Llegá a competente en medicina.", { type: "skill", any: ["medicina"], n: 2 }),
  ],
};

// Cuando terminó la cadena de su oficio: subir de nivel su mejor habilidad de talento, sin fin.
function masteryGoal(a) {
  const talents = TALENT[a.vocation] || [];
  const best = talents.slice().sort((p, q) => (a.skills?.[q]?.xp || 0) - (a.skills?.[p]?.xp || 0))[0];
  if (!best) return null;
  const next = Math.min(LEVELS.length - 1, skillLevel(a, best) + 1);
  if (skillLevel(a, best) >= LEVELS.length - 1) return null;
  return g(`Llegá a ${LEVELS[next]} en ${best}.`, { type: "skill", any: [best], n: next });
}

// Lo que el habitante tiene ahora, para contar desde acá.
export function baseOf(a) {
  return { stats: { ...a.stats }, made: { ...(a.made || {}) }, visited: (a.visited || []).length };
}

// [hecho, hace_falta]
export function progressOf(a, goal, base, levelOfY) {
  const c = goal.cond;
  const keys = c.any || [c.key];
  switch (c.type) {
    case "stat": return [Math.max(0, (a.stats?.[c.key] || 0) - (base.stats?.[c.key] || 0)), c.n];
    case "made": return [keys.reduce((s, k) => s + Math.max(0, (a.made?.[k] || 0) - (base.made?.[k] || 0)), 0), c.n];
    case "have": return [keys.reduce((s, k) => s + (a.inventory?.[k] || 0), 0), c.n];
    case "depth": return [levelOfY(a.y), c.n];
    case "regions": return [Math.max(0, (a.visited || []).length - (base.visited || 0)), c.n];
    case "skill": return [Math.max(...keys.map(k => skillLevel(a, k))), c.n];
    case "visit": return [Math.max(Math.abs(a.x - c.x), Math.abs(a.y - c.y)) <= 1 ? 1 : 0, 1];
    default: return [0, 1];
  }
}

// El encargo que le toca ahora (o null si no hay más).
export function currentGoal(a) {
  const st = a.goal;
  if (!st) return null;
  if (st.special) return st.special;
  const chain = CHAINS[a.vocation] || [];
  return st.i < chain.length ? chain[st.i] : masteryGoal(a);
}

export function isLastOfChain(a) {
  const chain = CHAINS[a.vocation] || [];
  return !a.goal?.special && a.goal?.i === chain.length - 1;
}

export { LEVELS, levelOf };
