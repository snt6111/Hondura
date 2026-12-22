// Piloto automático: los reflejos de cada enano, por reglas y sin llamar al modelo.
// Huir de una criatura peligrosa, comer con hambre, dormir de noche o cansado, juntar comida si no tiene.
// Cuando no hay nada de eso, el enano trabaja: si le toca pensar, decide el modelo; si no, su capataz (agents/capataz.js).
//
// La idea (prioridades fijas: peligro, después necesidades, después el trabajo; y que el juego siga andando
// aunque el modelo no conteste) viene de LLM Fortress (github.com/kttalley/llm-fortress, MIT, © 2026 Kristian Talley).
// No se copió código: su mundo es otro y este archivo está escrito para la API pública de Hondura.
//
// Todo es una función pura de lo que el enano percibe (o) y de un poco de estado propio (s), así se puede probar sin red.

// Casillas que se pueden pisar, según la leyenda del mapa (las estructuras no se cuentan: algunas no se pisan).
// el pantano (w) no: en el barro se camina a la mitad y no sirve para escapar
const WALKABLE = new Set([".", ":", "_", "o", "y", "b", ",", "h", "a", ";", "'", "q", "u", "e", "n"]);

export const PILOT_DEFAULTS = {
  eatAt: 60,          // come solo con hambre >= esto (si tiene comida)
  sleepAt: 15,        // duerme siempre con energía <= esto (si no hay peligro)
  nightSleepAt: 60,   // de noche, si está sin hacer nada, duerme con energía <= esto
  fleeHealth: 50,     // con menos salud, huye de cualquier criatura peligrosa
  fleeDanger: 12,     // sin un arma de verdad, huye de criaturas con peligro >= esto
  dangerRadius: 4,    // a cuántas casillas una criatura despierta y no dócil cuenta como peligro
  askAgainMs: 5 * 60_000, // no volver a preguntarle al modelo por la misma criatura antes de esto (salvo que lo lastime)
  needNear: 6,        // muy cansado, va a lo que cubre el descanso solo si está a estos pasos o menos
  needFar: 40,        // si no, va a lo que cubre una necesidad (cama, cofre, fogón, mesa, fuego) desde hasta estas casillas
  lowMood: 40,        // con el ánimo más bajo que esto, busca algo que lo levante (mesa, altar)
  starveAt: 80,       // con hambre >= esto y sin comida encima, corta lo que esté haciendo (o se levanta) para ir a buscar comida
};

const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// La criatura peligrosa más cercana (despierta, no dócil, a dangerRadius casillas o menos), o null.
export function threatOf(o, radius = PILOT_DEFAULTS.dangerRadius) {
  const near = (o.nearby_creatures || [])
    .filter(c => !c.asleep && c.tame === undefined && c.temper !== "dócil" && cheb(c, o.you) <= radius)
    .sort((p, q) => cheb(p, o.you) - cheb(q, o.you));
  return near[0] || null;
}

// Arma de verdad: algo que pegue más que un pico o un hacha de leñador.
export function armed(inventory, weapons = {}) {
  return Object.keys(inventory || {}).some(k => inventory[k] > 0 && (weapons[k]?.dmg || 0) >= 6);
}

// Adónde huir. Primero, el refugio que da el mundo (o.danger.refuge): la casilla más cercana adonde esa criatura
// no llega ni queda al lado (detrás de una puerta, en un túnel, cruzando agua). Si no hay, la casilla pisable
// que se ve en el mapa y queda más lejos de la criatura (y no tan lejos de donde está).
// avoid: casillas ("x,y") a las que ya intentó huir y no había camino.
export function fleeTarget(o, c, avoid = []) {
  const skip = new Set(avoid);
  const r = o.danger?.refuge;
  if (r && r.steps > 0 && o.danger.creature === c.id && !skip.has(`${r.x},${r.y}`)) return { x: r.x, y: r.y };
  const rows = o.map?.rows, tl = o.map?.top_left;
  if (!rows || !tl) return null;
  // solo casillas a las que se llega caminando por lo que se ve (antes elegía una del otro lado del agua o de la roca,
  // el mundo contestaba "No hay camino" y el enano se quedaba probando casillas vecinas hasta que lo mataban)
  const reach = new Set(), q = [[o.you.x - tl.x, o.you.y - tl.y]];
  const ok = (i, j) => j >= 0 && j < rows.length && i >= 0 && i < rows[j].length && (WALKABLE.has(rows[j][i]) || "@dm".includes(rows[j][i]) || (i === o.you.x - tl.x && j === o.you.y - tl.y));
  if (ok(...q[0])) reach.add(`${q[0][0]},${q[0][1]}`);
  while (q.length) {
    const [i, j] = q.shift();
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const ni = i + di, nj = j + dj, k = `${ni},${nj}`;
      if (reach.has(k) || !ok(ni, nj)) continue;
      reach.add(k); q.push([ni, nj]);
    }
  }
  let best = null, bestScore = -Infinity;
  for (let j = 0; j < rows.length; j++) {
    for (let i = 0; i < rows[j].length; i++) {
      if (!WALKABLE.has(rows[j][i]) || (reach.size && !reach.has(`${i},${j}`))) continue;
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
  // el agua de charco no se toma sola: da fiebre seguido, hay que hervirla
  const owned = Object.keys(food).filter(f => inventory?.[f] > 0 && f !== "dirty_water").sort((a, b) => food[a] - food[b]);
  const real = owned.filter(f => food[f] >= 15);
  return real.length ? real : owned;
}

// Qué comida salir a juntar: bayas en la superficie, hongos bajo tierra; si se ve la otra en el mapa, esa;
// y si no se ve ninguna de las dos pero hay agua (~) a la vista, pescar.
export function foodToGather(o) {
  const seen = (o.map?.rows || []).join("");
  const under = !/superficie/.test(o.you.level || "superficie");
  if (under && o.my_fortress && !seen.includes("h")) return "berries"; // gather va por la escalera de su casa
  if (!seen.includes("b") && !seen.includes("h") && seen.includes("~")) return "fish";
  if (under) return seen.includes("h") || !seen.includes("b") ? "mushroom" : "berries";
  return seen.includes("b") || !seen.includes("h") ? "berries" : "mushroom";
}

// Estado propio del piloto para cada enano. source: quién eligió lo que está haciendo ("modelo", "capataz" o "piloto").
export function newPilotState() {
  return { source: null, foodTry: 0, fleeAt: 0, fleeBad: [], fleeFails: 0 };
}

// La huida a "to" no arrancó (por ejemplo, "No hay camino"): no volver a elegir esa casilla mientras dure el peligro.
// Con 2 huidas fallidas seguidas, o si al huir perdió 15 de salud, el piloto deja de huir y, si queda tope de urgencias,
// que decida el modelo (pelear, cavar, otra salida). Sin tope, sigue huyendo.
export function fleeFailed(s, to) {
  s.fleeBad = [...(s.fleeBad || []), `${to.x},${to.y}`].slice(-8);
  s.fleeFails = (s.fleeFails || 0) + 1;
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
//   { work: true }       está libre y no le toca pensar: que su capataz le dé trabajo
//   null                 nada por ahora (está haciendo algo)
// Usar lo que cubre una necesidad: el mundo manda en needs_near la opción más cercana para cada una (una cama, un cofre
// con comida, un fogón donde cocinar lo que lleva, una mesa, un altar, un fuego) con los pasos para usarla. El piloto no
// sabe de camas ni de cofres: cualquier estructura que declare qué cubre (serves, en src/world.js) se usa sola.
// max: hasta cuántas casillas vale la pena ir. Devuelve { act, args, why } o null (no hay, está lejos o ya está ahí).
export function usar(o, need, max, why) {
  const n = o.needs_near?.[need];
  if (!n || n.dist > max || !n.use?.length) return null;
  const steps = n.use.map(st => ({ action: st.action, args: st.args || {} }));
  if (steps.length === 1) return { act: steps[0].action, args: steps[0].args, why: `${why} (${n.type})` };
  return { act: "plan", args: { steps }, why: `${why}: ir a ${n.type === "door" ? "un refugio" : n.type}` };
}
const moodNum = you => Number(/\((\d+)\)/.exec(you?.mood || "")?.[1] ?? 60);

// Qué comida salir a juntar, sin repetir la que hace poco no encontró (last_result "No encontrás X a tu alcance").
// Bajo tierra y sin nada a mano, sube por la escalera más cercana. Antes repetía la misma tanda fallida hasta morirse de hambre.
const FOOD_TRY = ["berries", "mushroom", "fish"];
export function gatherFood(o, s, why) {
  const tick = o.time?.tick ?? 0, bad = (s.foodBad ||= {});
  const first = foodToGather(o);
  const ok = [first, ...FOOD_TRY].filter((r, i, a) => a.indexOf(r) === i && !(bad[r] > tick));
  if (ok.length) return { act: "gather", args: { resource: ok[0], amount: 3 }, why };
  const up = !/superficie/.test(o.you.level || "superficie") && (o.nearby_structures || []).filter(st => st.type === "stairs_up").sort((a, b) => cheb(a, o.you) - cheb(b, o.you))[0];
  if (up) return { act: "plan", args: { steps: [{ action: "move_to", args: { x: up.x, y: up.y } }, { action: "use_stairs", args: {} }] }, why: `${why}: subir, abajo no hay` };
  for (const k of Object.keys(bad)) delete bad[k]; // probó todo: vuelve a empezar
  return { act: "gather", args: { resource: first, amount: 3 }, why };
}

// Lo que está haciendo ya es juntar comida (juntar berries en (x,y), juntar mushroom…).
const gatheringFood = (doing, food = {}) => { const m = /^juntar (\S+)/.exec(doing || ""); return !!m && (food[m[1]] || 0) > 0 && m[1] !== "water"; };

// Si fue a usar algo y no había camino (una puerta ajena, un muro nuevo), esa necesidad se cubre de otra forma por 6 horas de juego.
// Antes insistía con la misma cama hasta morirse de agotamiento, cuando podía dormir en el suelo.
export function pilot(o, s, ctx = {}, cfg = PILOT_DEFAULTS) {
  const tick = o.time?.tick ?? 0, near = o.needs_near || {};
  if (s.yendo && /No hay camino/.test(o.last_result || "")) (s.sinPaso ||= {})[s.yendo] = tick + 36;
  const libre = Object.fromEntries(Object.entries(near).filter(([need]) => !(s.sinPaso?.[need] > tick)));
  const r = decidir(o.needs_near ? { ...o, needs_near: libre } : o, s, ctx, cfg);
  if (r) {
    // ya va caminando a cubrir una necesidad: que llegue. Antes, con hambre y sueño a la vez, cambiaba de idea cada vuelta
    // entre la cama y el cofre y se moría en el camino
    if (r.act === "plan" && s.yendo && s.yendoAt > tick - 12 && !/^huir|sitiado/.test(r.why) && /^caminar.*orden larga/.test(o.you.doing || "")) return null;
    const paso = r.act === "plan" && r.args.steps[0]?.action === "move_to" && r.args.steps[0].args;
    s.yendo = paso ? Object.keys(libre).find(k => libre[k].x === paso.x && libre[k].y === paso.y) || null : null;
    s.yendoAt = tick;
  }
  return r;
}

function decidir(o, s, ctx, cfg) {
  const you = o.you, now = ctx.now ?? Date.now();
  const idle = !you.doing;
  const sleeping = /dorm/i.test(you.doing || "");
  const noHay = /No encontrás (\S+) a tu alcance/.exec(o.last_result || "");
  if (noHay) (s.foodBad ||= {})[noHay[1]] = (o.time?.tick ?? 0) + 36; // 6 horas de juego sin buscar eso acá
  const threat = threatOf(o, cfg.dangerRadius);
  // 1a. Defensa en grupo: el mundo hizo la cuenta y entre todos le ganan. Van juntos (y no de a uno a esconderse).
  const def = o.needs_near?.defensa;
  if (def && !/^pelear/.test(you.doing || "") && !sleeping) return { act: "attack", args: { ...def.use[0].args }, why: `defender con los demás: ${def.type}` };
  if (def && /^pelear/.test(you.doing || "")) return null;
  // 1. Peligro. Huir por reglas si está flojo, desarmado ante algo fuerte o sin tope; si puede pelear, que decida el modelo.
  if (threat) {
    // Sitiado: está donde la criatura no llega (o ya no aguanta más). Comer y dormir siguen valiendo, y sin comida hay que
    // salir a pelear antes de no tener fuerzas. Antes el peligro tapaba el hambre y el sueño: con una criatura rondando la
    // casa, un pueblo entero se quedó escondido hasta morir de hambre.
    const refugio = o.danger?.creature === threat.id && o.danger.refuge?.steps === 0;
    // ya salió a pelear por hambre: termina la pelea. Antes huía en la vuelta siguiente, volvía a salir, y así hasta morirse de hambre.
    if (/^pelear/.test(you.doing || "") && s.siegeFight === threat.id && you.health >= 40) return null;
    if (!/^pelear/.test(you.doing || "") && (refugio || you.hunger >= 90 || you.energy <= 5)) {
      const hay = foodsOf(you.inventory, ctx.food);
      if (hay.length && you.hunger >= cfg.eatAt && (idle || you.hunger >= 75)) return { act: "eat", args: { item: hay[0] }, why: "hambre (sitiado)" };
      if (!sleeping && you.energy <= cfg.sleepAt) return { act: "sleep", args: {}, why: "cansancio (sitiado)" };
      if (!hay.length && you.hunger >= (cfg.starveAt ?? 80) && you.health >= 40) {
        const u = refugio && !(s.siegeTry > (o.time?.tick ?? 0)) && usar(o, "comida", 6, "sitiado: comida a mano");
        if (u) { s.siegeTry = (o.time?.tick ?? 0) + 24; return u; }
        s.siegeFight = threat.id;
        return { act: "attack", args: { target: threat.id }, why: `sitiado y sin comida: salir a pelear con ${threat.species || "la criatura"}` };
      }
      // malherido y muerto de hambre: pelear no puede y quedarse es morir; sale a buscar comida aunque haya peligro
      if (!hay.length && you.hunger >= 90) {
        if (gatheringFood(you.doing, ctx.food) || /orden larga/.test(you.doing || "") || (o.time?.tick ?? 0) < (s.salirTry || 0)) return null;
        s.salirTry = (o.time?.tick ?? 0) + 6;
        return usar(o, "comida", cfg.needFar, "sitiado y muerto de hambre") || gatherFood(o, s, "sitiado y muerto de hambre: salir a buscar comida");
      }
      if (sleeping && refugio) return null;
    }
    const weak = you.health < cfg.fleeHealth || (!armed(you.inventory, ctx.weapons) && (threat.danger || 0) >= cfg.fleeDanger);
    // huir no sirve si la criatura lo sigue lastimando: con 15 de salud menos desde que empezó a huir, que decida el modelo
    const fleeingFails = (s.fleeFails || 0) >= 2 || (s.fleeHealth0 != null && you.health <= s.fleeHealth0 - 15);
    if ((weak || !ctx.canUrge) && (!fleeingFails || !ctx.canUrge)) {
      // ya está huyendo hace poco: dejarlo caminar en vez de recalcular cada vuelta
      if (!idle && now - s.fleeAt < 20_000) return null;
      // ya está en un refugio (la criatura no llega ni queda al lado): quedarse quieto
      if (o.danger?.creature === threat.id && o.danger.refuge?.steps === 0) return null;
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

  // 1b. Herida que sangra o se infectó (you.treat_with dice qué pide): se trata ya, por reglas y sin llamar al modelo.
  //     Si lleva lo que pide (o alcanza con las manos), se trata solo; si no, va a lo que cubre la curación (el cofre de la
  //     casa con vendas: saca una y se trata); si no hay, sin hacer nada, se acuesta en una cama a esperar que pare.
  //     Corta lo que esté haciendo, menos pelear, dormir o ya estar tratándose. Reintenta cada 6 ticks como mucho.
  //     Antes nadie se curaba: Durni y Kelda murieron desangrados con cortes sin vendar.
  const tw = you.treat_with;
  if (tw && !/^pelear|^tratar|dorm/i.test(you.doing || "") && !((o.time?.tick ?? 0) - (s.healTry ?? -99) < 6)) {
    s.healTry = o.time?.tick ?? 0;
    if (tw === "las manos" || (you.inventory?.[tw] || 0) > 0) return { act: "treat", args: { who: you.name }, why: `herida: tratarse (${tw})` };
    const u = usar(o, "curacion", cfg.needFar, `herida: buscar ${tw}`);
    if (u) return u;
    if (idle) { const b = usar(o, "descanso", cfg.needFar, "herida: acostarse a esperar que pare"); if (b) return b; }
  }

  // 2. Comer (reflejo): con hambre y comida encima. Si está ocupado, espera a tener mucha hambre.
  const foods = foodsOf(you.inventory, ctx.food);
  if (you.hunger >= cfg.eatAt && foods.length && (idle || you.hunger >= 75)) return { act: "eat", args: { item: foods[0] }, why: "hambre" };

  // 2b. Quedó del otro lado de un muro o de la roca: abrir un paso para volver a su casa. Si no le sale, no insiste por
  //     6 horas de juego y sigue con lo demás.
  if (idle && !(s.salidaTry > (o.time?.tick ?? 0))) {
    const u = usar(o, "salida", cfg.needFar, "quedó afuera: abrir un paso");
    if (u) { s.salidaTry = (o.time?.tick ?? 0) + 36; return u; }
  }

  // 3. Dormir: muy cansado siempre; de noche, si está sin hacer nada y algo cansado. Si tiene a mano algo que cubre el
  //    descanso (una cama), va y se acuesta ahí; muy cansado, solo si está a pocos pasos. Si no, duerme donde está.
  //    Muerto de hambre y ya juntando comida, termina de juntar: antes iba y venía entre las bayas y la cama hasta morirse.
  const comiendoYa = you.hunger >= (cfg.starveAt ?? 80) && !foods.length && you.energy > 6;
  if (!sleeping && !(comiendoYa && gatheringFood(you.doing, ctx.food)) && (you.energy <= cfg.sleepAt || (o.time?.night && idle && you.energy <= cfg.nightSleepAt))) {
    const cansado = you.energy <= cfg.sleepAt;
    const why = o.time?.night && !cansado ? "es de noche" : "cansancio";
    return usar(o, "descanso", cansado ? cfg.needNear : cfg.needFar, why) || { act: "sleep", args: {}, why };
  }

  // 3b. Muerto de hambre y sin comida encima: cortar lo que esté haciendo (una orden larga, una excavación, dormir) e ir a
  //     buscar comida. Sin esto, un enano ocupado lejos de casa podía pasar días con la tarea y morirse de hambre.
  //     No corta una pelea ni una tanda de comida que ya está juntando. Reintenta cada 6 ticks como mucho.
  if (!idle && !(sleeping && you.energy <= 12 && you.hunger < 100) && you.hunger >= (cfg.starveAt ?? 80) && !foods.length && !/^pelear|^cosechar/.test(you.doing) && !gatheringFood(you.doing, ctx.food)
      && !((o.time?.tick ?? 0) - (s.starveTry ?? -99) < 6)) {
    s.starveTry = o.time?.tick ?? 0;
    return usar(o, "comida", cfg.needFar, "muerto de hambre: cortar la tarea")
      || gatherFood(o, s, "muerto de hambre: cortar la tarea y buscar comida");
  }

  // 4. Le toca pensar por ritmo: si está libre, o si lo que hace se lo dio el capataz (el modelo puede cambiar el rumbo).
  //    Una orden que eligió el modelo se deja terminar.
  const thinkNow = ctx.thinkDue && ctx.canThink;
  if (!idle) return thinkNow && s.source === "capataz" && !sleeping ? { think: "ritmo" } : null;

  // 5. Hambre sin comida: lo que cubra la comida (un cofre con comida, un fogón para cocinar lo que lleva); si no hay,
  //    salir a juntar. Si ya lo intentó hace poco y no anduvo, que piense el modelo.
  if (you.hunger >= cfg.eatAt && !foods.length) {
    const u = usar(o, "comida", cfg.needFar, "hambre");
    if (u) return u;
    if (now - s.foodTry > 10 * 60_000 || !ctx.canUrge) {
      s.foodTry = now;
      return gatherFood(o, s, "juntar comida");
    }
    return { think: "hambre" };
  }

  // 5b. Otras necesidades, todas igual: si la tiene y hay algo a mano que la cubre, va y lo usa.
  //     Frío: arrimarse a un fuego. Ánimo bajo: una mesa para comer o un altar. Con hambre y algo para cocinar, cocinarlo.
  //     La gente de la casa: a la fiesta van todos y se quedan; y si hace rato que no charla con nadie, va y charla.
  //     Antes que nada, la expedición: con ella se va y se vuelve.
  const ex = o.needs_near?.expedicion;
  if (ex) return usar(o, "expedicion", 200, "expedición");
  const fiesta = o.needs_near?.fiesta, junto = o.needs_near?.compania;
  if (fiesta?.dist === 0 && !(junto?.dist <= 3)) return null; // ya está en la fiesta: se queda
  for (const [need, when, why] of [
    ["armas", true, "armarse"],
    ["practica", true, "practicar"],
    ["fiesta", fiesta && fiesta.dist > 0, "hay fiesta"],
    ["compania", junto, "charlar un rato"],
    ["calor", you.cold, "frío"],
    ["animo", moodNum(you) < cfg.lowMood, "ánimo bajo"],
    ["comida", you.hunger >= cfg.eatAt / 2 && o.needs_near?.comida?.use?.some(x => x.action === "craft"), "cocinar lo que lleva"],
  ]) {
    if (!when) continue;
    const u = usar(o, need, cfg.needFar, why);
    if (u && !(s.needTry?.[need] > (o.time?.tick ?? 0))) { (s.needTry ||= {})[need] = (o.time?.tick ?? 0) + 12; return u; }
  }

  // 6. Salud baja: curarse o buscar ayuda lo decide el modelo.
  if (you.health < 50 && ctx.canUrge) return { think: "salud" };

  // 7. Libre: decide el modelo si le toca; si no, trabaja con su capataz (también cuando ya se gastó el tope del día).
  return thinkNow ? { think: "ritmo" } : { work: true };
}
