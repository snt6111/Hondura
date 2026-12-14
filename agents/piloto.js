// Piloto automático: lo rutinario de cada enano se decide con reglas, sin llamar al modelo.
// Comer con hambre, dormir de noche o cansado, huir de una criatura peligrosa, juntar comida si no tiene,
// y seguir con su última orden mientras no le toca decidir (o cuando ya se gastó el tope diario de llamadas).
// El modelo queda para lo que importa: avisos, charla, peleas que se pueden ganar, salud baja y el plan de cada rato.
//
// La idea (prioridades fijas: peligro, después necesidades, después seguir la tarea; y que el juego siga andando
// aunque el modelo no conteste) viene de LLM Fortress (github.com/kttalley/llm-fortress, MIT, © 2026 Kristian Talley).
// No se copió código: su mundo es otro y este archivo está escrito para la API pública de Hondura.
//
// Todo es una función pura de lo que el enano percibe (o) y de un poco de estado propio (s), así se puede probar sin red.

// Casillas que se pueden pisar, según la leyenda del mapa (las estructuras no se cuentan: algunas no se pisan).
const WALKABLE = new Set([".", ":", "_", "o", "y", "b", ",", "h", "a"]);
// Órdenes que se pueden repetir tal cual: juntar y fabricar. Construir, cavar en un lugar o caminar a un punto no.
const REPEATABLE = new Set(["gather", "craft"]);
const OK = /Terminaste tu |^Juntaste |^Fabricaste |^Cosechaste /;
const FAIL = /se cortó|No pudiste|no podés|ya no está|te falta|Te falta|No hay |no hay /;

export const PILOT_DEFAULTS = {
  eatAt: 60,          // come solo con hambre >= esto (si tiene comida)
  sleepAt: 15,        // duerme siempre con energía <= esto (si no hay peligro)
  nightSleepAt: 60,   // de noche, si está sin hacer nada, duerme con energía <= esto
  fleeHealth: 50,     // con menos salud, huye de cualquier criatura peligrosa
  fleeDanger: 12,     // sin un arma de verdad, huye de criaturas con peligro >= esto
  dangerRadius: 4,    // a cuántas casillas una criatura despierta y no dócil cuenta como peligro
  repeatMax: 2,       // veces seguidas que repite su última orden antes de volver a pensar (si hay tope)
  repeatMaxOut: 12,   // lo mismo, cuando ya se gastó el tope del día
  askAgainMs: 5 * 60_000, // no volver a preguntarle al modelo por la misma criatura antes de esto (salvo que lo lastime)
};

const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// La criatura peligrosa más cercana (despierta, no dócil, a dangerRadius casillas o menos), o null.
export function threatOf(o, radius = PILOT_DEFAULTS.dangerRadius) {
  const near = (o.nearby_creatures || [])
    .filter(c => !c.asleep && c.temper !== "dócil" && cheb(c, o.you) <= radius)
    .sort((p, q) => cheb(p, o.you) - cheb(q, o.you));
  return near[0] || null;
}

// Arma de verdad: algo que pegue más que un pico o un hacha de leñador.
export function armed(inventory, weapons = {}) {
  return Object.keys(inventory || {}).some(k => inventory[k] > 0 && (weapons[k]?.dmg || 0) >= 6);
}

// Adónde huir: la casilla pisable que se ve en el mapa y queda más lejos de la criatura (y no tan lejos de donde está).
// avoid: casillas ("x,y") a las que ya intentó huir y no había camino.
export function fleeTarget(o, c, avoid = []) {
  const rows = o.map?.rows, tl = o.map?.top_left;
  if (!rows || !tl) return null;
  const skip = new Set(avoid);
  let best = null, bestScore = -Infinity;
  for (let j = 0; j < rows.length; j++) {
    for (let i = 0; i < rows[j].length; i++) {
      if (!WALKABLE.has(rows[j][i])) continue;
      const p = { x: tl.x + i, y: tl.y + j };
      if (skip.has(`${p.x},${p.y}`)) continue;
      const score = cheb(p, c) * 2 - cheb(p, o.you) * 0.5;
      if (score > bestScore) { bestScore = score; best = p; }
    }
  }
  return best && cheb(best, c) > cheb(o.you, c) ? best : null;
}

// Comida que conviene comer primero: lo que menos llena (bayas antes que guisos); agua y bebida solo si no hay otra cosa.
export function foodsOf(inventory, food = {}) {
  const owned = Object.keys(food).filter(f => inventory?.[f] > 0).sort((a, b) => food[a] - food[b]);
  const real = owned.filter(f => food[f] >= 15);
  return real.length ? real : owned;
}

// Qué comida salir a juntar: bayas en la superficie, hongos bajo tierra; si se ve la otra en el mapa, esa.
export function foodToGather(o) {
  const seen = (o.map?.rows || []).join("");
  const under = !/superficie/.test(o.you.level || "superficie");
  if (under) return seen.includes("h") || !seen.includes("b") ? "mushroom" : "berries";
  return seen.includes("b") || !seen.includes("h") ? "berries" : "mushroom";
}

// Si una orden se puede repetir sin pensar: un gather o craft suelto, o un plan hecho solo de eso.
export function repeatable(action, args) {
  if (REPEATABLE.has(action)) return true;
  if (action === "plan") return Array.isArray(args?.steps) && args.steps.length > 0 && args.steps.every(st => REPEATABLE.has(st?.action));
  return false;
}

// Cómo terminó la última orden, según el último resultado que ve el enano: true, false o null (no se sabe).
export function orderWorked(lastResult) {
  const t = String(lastResult || "");
  if (FAIL.test(t)) return false;
  if (OK.test(t)) return true;
  return null;
}

// Estado propio del piloto para cada enano: la última orden, cuántas veces la repitió y cuándo intentó cosas.
export function newPilotState() {
  return { order: null, ok: null, repeats: 0, foodTry: 0, fleeAt: 0, fleeBad: [], fleeFails: 0 };
}

// La huida a "to" no arrancó (por ejemplo, "No hay camino"): no volver a elegir esa casilla mientras dure el peligro.
// Con 2 huidas fallidas seguidas, o si al huir perdió 15 de salud, el piloto deja de huir y, si queda tope de urgencias,
// que decida el modelo (pelear, cavar, otra salida). Sin tope, sigue huyendo.
export function fleeFailed(s, to) {
  s.fleeBad = [...(s.fleeBad || []), `${to.x},${to.y}`].slice(-8);
  s.fleeFails = (s.fleeFails || 0) + 1;
}

// Lo que el enano eligió con el modelo: si se puede repetir, queda como "su orden".
export function rememberOrder(s, action, args) {
  if (repeatable(action, args)) { s.order = { action, args }; s.ok = null; s.repeats = 0; }
  else if (!["say", "note", "eat", "sleep", "give", "offer_trade", "accept_trade", "equip"].includes(action)) s.order = null;
}

// Se le preguntó al modelo qué hacer con esta criatura: no volver a preguntar por un rato.
export function askedAbout(s, id, health, now = Date.now()) { s.asked = { id, at: now, health }; }

// Decide qué hacer en este momento.
//   o: lo que percibe el enano (/api/look)
//   s: estado del piloto (newPilotState)
//   ctx: { now, food, weapons, canThink (queda tope para decisiones comunes), canUrge (queda tope con la reserva), thinkDue (ya le toca decidir por ritmo) }
// Devuelve una de estas:
//   { act, args, why }   hacerlo por reglas, sin modelo
//   { think: motivo }    llamar al modelo (peligro, hambre, salud, ritmo). Con peligro va about: id de la criatura;
//                        quien llame al modelo anota s.asked = { id, at, health } (ver askedAbout)
//   null                 nada por ahora
export function pilot(o, s, ctx = {}, cfg = PILOT_DEFAULTS) {
  const you = o.you, now = ctx.now ?? Date.now();
  const idle = !you.doing;
  const sleeping = /dorm/i.test(you.doing || "");
  const threat = threatOf(o, cfg.dangerRadius);
  // cómo le fue a su orden: se anota cuando el resultado lo dice (comer o dormir después no lo borran)
  const worked = orderWorked(o.last_result);
  if (s.order && worked !== null) s.ok = worked;

  // 1. Peligro. Huir por reglas si está flojo, desarmado ante algo fuerte o sin tope; si puede pelear, que decida el modelo.
  if (threat) {
    const weak = you.health < cfg.fleeHealth || (!armed(you.inventory, ctx.weapons) && (threat.danger || 0) >= cfg.fleeDanger);
    // huir no sirve si la criatura lo sigue lastimando: con 15 de salud menos desde que empezó a huir, que decida el modelo
    const fleeingFails = (s.fleeFails || 0) >= 2 || (s.fleeHealth0 != null && you.health <= s.fleeHealth0 - 15);
    if ((weak || !ctx.canUrge) && (!fleeingFails || !ctx.canUrge)) {
      // ya está huyendo hace poco: dejarlo caminar en vez de recalcular cada vuelta
      if (!idle && now - s.fleeAt < 20_000) return null;
      const to = fleeTarget(o, threat, s.fleeBad || []);
      if (to) { s.fleeAt = now; if (s.fleeHealth0 == null) s.fleeHealth0 = you.health; return { act: "move_to", args: to, why: `huir de ${threat.species || "una criatura"}` }; }
    }
    // Ya le preguntó al modelo por esta misma criatura hace poco y no lo lastimó desde entonces: sigue con lo que eligió.
    const a = s.asked;
    if (a && a.id === threat.id && now - a.at < cfg.askAgainMs && you.health > a.health - 10) return null;
    return ctx.canUrge ? { think: "peligro", about: threat.id } : null;
  }

  // sin peligro cerca: se olvidan las huidas fallidas
  if (s.fleeFails || s.fleeBad?.length || s.fleeHealth0 != null) { s.fleeFails = 0; s.fleeBad = []; s.fleeHealth0 = null; }

  // 2. Comer (reflejo): con hambre y comida encima. Si está ocupado, espera a tener mucha hambre.
  const foods = foodsOf(you.inventory, ctx.food);
  if (you.hunger >= cfg.eatAt && foods.length && (idle || you.hunger >= 75)) return { act: "eat", args: { item: foods[0] }, why: "hambre" };

  // 3. Dormir: muy cansado siempre; de noche, si está sin hacer nada y algo cansado.
  if (!sleeping && (you.energy <= cfg.sleepAt || (o.time?.night && idle && you.energy <= cfg.nightSleepAt))) {
    return { act: "sleep", args: {}, why: o.time?.night && you.energy > cfg.sleepAt ? "es de noche" : "cansancio" };
  }

  if (!idle) return null; // está haciendo algo: el mundo sigue su orden solo

  // 4. Hambre sin comida: salir a juntar comida. Si ya lo intentó hace poco y no anduvo, que piense el modelo.
  if (you.hunger >= cfg.eatAt && !foods.length) {
    if (now - s.foodTry > 10 * 60_000 || !ctx.canUrge) {
      s.foodTry = now;
      return { act: "gather", args: { resource: foodToGather(o), amount: 3 }, why: "juntar comida" };
    }
    return { think: "hambre" };
  }

  // 5. Salud baja: curarse o buscar ayuda lo decide el modelo.
  if (you.health < 50 && ctx.canUrge) return { think: "salud" };

  // 6. Seguir con su orden: si la última salió bien y todavía no le toca pensar (o ya no hay tope), repetirla.
  const limit = ctx.canThink ? cfg.repeatMax : cfg.repeatMaxOut;
  if (s.order && (!ctx.thinkDue || !ctx.canThink) && s.repeats < limit && s.ok === true) {
    s.repeats++;
    return { act: s.order.action, args: s.order.args, why: `seguir con su orden (${s.repeats} de ${limit})` };
  }

  // 7. Le toca decidir por ritmo.
  if (ctx.thinkDue && ctx.canThink) return { think: "ritmo" };
  return null;
}
