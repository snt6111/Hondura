// Necesidades y "objetos inteligentes": cada estructura dice en STRUCTURES (campo serves) qué necesidad cubre y con qué uso.
// El mundo arma, para cada habitante, la opción más cercana que le sirve ahora para cada necesidad (needs_near en lo que percibe),
// con los pasos para usarla. El piloto, el capataz, los seguidores y el modelo leen eso y no saben nada de camas ni cofres:
// una estructura nueva que declare serves se usa sola, sin código aparte (como los objetos que "anuncian" lo que dan en los
// juegos de simulación de gente: el habitante elige por necesidad y distancia, y el objeto dice cómo se usa).
//
// Para sumar una estructura que cubre una necesidad: ponerle serves: [{ need, how }] en STRUCTURES, con un how de USOS.
// Para sumar una forma de uso nueva: agregarla a USOS (con su reach, cuándo sirve y qué acciones hacer).
import { FOOD, RECIPES } from "./world.js";
import { roomEffect } from "./cuartos.js";
import { companiaDe, fiestaPara } from "./sociedad.js";
import { arteParaAnimo } from "./arte.js";
import { armasPara, defensaPara, expedicionPara, quiereP } from "./ejercito.js";
import { worstWound, supplyFor } from "./wounds.js";

// Lo que le puede faltar a un habitante. desc: lo que lee el enano.
export const NEEDS = {
  descanso: "dormir para recuperar energía",
  comida: "comer cuando hay hambre",
  calor: "no pasar frío (da hambre y enferma)",
  animo: "levantar el ánimo",
  refugio: "esconderse de una criatura brava",
  curacion: "tratar una herida que sangra o se infectó (con lo que pide: venda, tablilla o ungüento)",
  salida: "volver a pasar a tu casa cuando un muro, un mueble o la roca te cierra el paso",
  compania: "charlar con alguien de tu casa: los acerca y levanta el ánimo",
  armas: "tomar del cofre el arma o la protección que te falta",
  defensa: "pelear con una criatura brava cuando entre todos le ganan",
  practica: "practicar con el arma",
  expedicion: "seguir a la expedición de tu casa",
  fiesta: "ir a la fiesta de tu casa y quedarse hasta que termine",
};
// Las que no cubre una estructura que las declare: opcion(w, a) devuelve lo mismo que arma needsNear para las demás, o null.
export const OTRAS = {
  salida: (w, a) => { const s = w.salidaDe(a); return s && { type: s.type, x: s.x, y: s.y, dist: cheb(s, a), use: [{ action: s.do, args: { x: s.x, y: s.y } }] }; },
  compania: companiaDe, fiesta: fiestaPara, // la gente de la casa (src/sociedad.js)
  armas: armasPara, defensa: defensaPara, expedicion: expedicionPara, // src/ejercito.js
  animo: arteParaAnimo, // una obra de su casa (src/arte.js), si queda más cerca que la mesa o el altar
};

const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const realFoods = inv => Object.keys(FOOD).filter(k => (inv[k] || 0) > 0 && FOOD[k] >= 15);

// Formas de usar una estructura. reach: a cuántas casillas hay que estar (0: encima). ok(w, a, st): si ahora le sirve
// a este habitante (por ejemplo, el cofre tiene comida). steps(w, a, st): las acciones para usarla, ya parado ahí.
// at(w, a, st): adónde ir, si no es la estructura misma (el refugio es la casilla adonde la criatura no llega).
// gain: cuánto rinde (sirve para elegir entre dos que quedan a la misma distancia).
export const USOS = {
  acostarse: {
    desc: "acostarse encima (sleep)", reach: 0, gain: 2,
    ok: (w, a, st) => !!roomEffect(w, st.x, st.y, "descanso") && !Object.values(w.agents).some(o => o.alive && o.id !== a.id && o.x === st.x && o.y === st.y && o.task?.type === "sleep"),
    steps: () => [{ action: "sleep" }],
  },
  sacar_comida: {
    desc: "sacar comida (withdraw)", reach: 1, gain: 1,
    ok: (w, a, st) => !!bestStored(w, st) && mayWithdraw(w, a, st),
    steps: (w, a, st) => { const [item, q] = bestStored(w, st); return [{ action: "withdraw", args: { item, qty: Math.min(3, q) } }]; },
  },
  cocinar: {
    desc: "cocinar lo que llevás (craft)", reach: 2, gain: 2,
    ok: (w, a, st) => !!bestCook(w, a, st),
    steps: (w, a, st) => [{ action: "craft", args: { recipe: bestCook(w, a, st) } }],
  },
  comer_en_la_mesa: {
    desc: "comer al lado (eat)", reach: 2, gain: 1,
    ok: (w, a) => realFoods(a.inventory || {}).length > 0,
    steps: (w, a) => [{ action: "eat", args: { item: realFoods(a.inventory).sort((p, q) => FOOD[p] - FOOD[q])[0] } }],
  },
  sacar_cura: {
    desc: "sacar lo que pide tu herida (withdraw) y tratarte (treat)", reach: 1, gain: 2,
    ok: (w, a, st) => !!cureIn(w, a, st) && mayWithdraw(w, a, st),
    steps: (w, a, st) => [{ action: "withdraw", args: { item: cureIn(w, a, st), qty: 1 } }, { action: "treat", args: { who: a.name } }],
  },
  arrimarse: { desc: "quedarse cerca (a 3 o menos)", reach: 2, gain: 1, ok: () => true, steps: () => [] },
  rezar: {
    desc: "quedarse cerca un rato", reach: 2, gain: 1,
    ok: (w, a) => !(a.feelings || []).some(x => x.t === "rezó en el templo" && x.until > w.tick),
    steps: () => [],
  },
  practicar: { desc: "practicar al lado (entrenar)", reach: 1, gain: 1, ok: quiereP, steps: () => [{ action: "entrenar" }] },
  resguardarse: {
    desc: "meterse donde la criatura no llega", reach: 0, gain: 3,
    at: (w, a) => { const d = w.dangerView(a); return d?.refuge && d.refuge.steps > 0 ? d.refuge : null; },
    ok: () => true, steps: () => [],
  },
};

// Lo que pide la herida más urgente (si sangra o está infectada), si este cofre lo tiene y el herido no lo lleva encima.
function cureIn(w, a, st) {
  const wd = worstWound(a);
  if (!wd || !(wd.bleeding || wd.infected)) return null;
  const need = supplyFor(wd);
  if (!need || (a.inventory?.[need] || 0) > 0) return null;
  return (w.chests[w.key(st.x, st.y)]?.[need] || 0) > 0 ? need : null;
}
// La comida que más llena de un cofre: [item, cantidad] o null.
function bestStored(w, st) {
  const store = w.chests[w.key(st.x, st.y)] || {};
  return Object.entries(store).filter(([k, q]) => q > 0 && FOOD[k] >= 15).sort((p, q) => FOOD[q[0]] - FOOD[p[0]])[0] || null;
}
// Del cofre de una fortaleza sacan solo sus miembros (los restos y los de la montaña, cualquiera).
function mayWithdraw(w, a, st) {
  const owner = w.fortressAt(st.x, st.y), s = w.structureAt(st.x, st.y);
  return !owner || s?.by === "la montaña" || String(s?.by || "").startsWith("restos") || a.fortress === owner.key;
}
// La receta de esa estación que más comida da con lo que lleva encima (y que llena más que lo que gasta).
function bestCook(w, a, st) {
  const inv = a.inventory || {};
  let best = null, bestGain = 0;
  for (const [k, r] of Object.entries(RECIPES || {})) {
    if (r.station !== st.type || r.tool) continue;
    if (!Object.entries(r.in || {}).every(([i, n]) => (inv[i] || 0) >= n)) continue;
    const out = Object.entries(r.out || {}).reduce((n, [i, q]) => n + (FOOD[i] || 0) * q, 0);
    const spent = Object.entries(r.in || {}).reduce((n, [i, q]) => n + (FOOD[i] || 0) * q, 0);
    if (out - spent > bestGain) { bestGain = out - spent; best = k; }
  }
  return best;
}

// Para cada necesidad, la opción más cercana que le sirve ahora a este habitante, de todos los pisos adonde llega la escalera de su casa: las de su fortaleza
// hasta FAR casillas, las demás hasta las que ve. { need: { type, x, y, dist, use: [acciones] } }.
export const FAR = 40;
export const PISO_LEJOS = 8;
export function needsNear(w, a, seeRadius, levelOf, STRUCTURES) {
  const out = {}, best = {}, atMemo = {};
  const lvl = levelOf(a.y), home = w.fortressOf(a), pies = new Set(home ? w.piesDe(home).map(p => p.lvl) : []);
  for (const [k, s] of Object.entries(w.structures)) {
    const serves = STRUCTURES[s.type]?.serves;
    if (!serves) continue;
    const [x, y] = k.split(",").map(Number);
    const st = { x, y, type: s.type };
    // en otro piso, solo lo de su casa y si la escalera de la casa llega: cada piso cuenta como PISO_LEJOS casillas más
    const pisos = levelOf(y) - lvl;
    if (pisos && !(home && (lvl === 0 || pies.has(lvl)) && (levelOf(y) === 0 || pies.has(levelOf(y))))) continue;
    const suya = w.fortressAt(x, y);
    if (suya && suya !== home && suya.planos?.length) continue; // detrás de las puertas de otra casa: no lo dejan pasar
    const d0 = (pisos ? w.colDist(st, a) : cheb(st, a)) + Math.abs(pisos) * PISO_LEJOS;
    const mine = home && w.colDist(st, home) <= w.radiusOf(home);
    if (pisos && (!mine || w.hostileNear(st, 8))) continue;
    if (d0 > (mine ? FAR : seeRadius * 2)) continue;
    for (const { need, how } of serves) {
      const u = USOS[how];
      if (!u || !u.ok(w, a, st)) continue;
      const at = u.at ? (atMemo[how] ??= u.at(w, a, st) || false) : st; // at no depende de la estructura: una vez por uso
      if (!at) continue;
      const d = at === st ? d0 : cheb(at, a);
      const score = d - (u.gain || 0) - (mine ? 2 : 0);
      if (best[need] != null && best[need] <= score) continue;
      best[need] = score;
      out[need] = { type: s.type, x: at.x, y: at.y, dist: d, use: d > u.reach ? [{ action: "move_to", args: { x: at.x, y: at.y } }, ...u.steps(w, a, st)] : u.steps(w, a, st) };
    }
  }
  for (const [need, opcion] of Object.entries(OTRAS)) { const n = opcion(w, a); if (n && !(out[need]?.dist <= n.dist)) out[need] = n; }
  return out;
}

// Para el catálogo: "cubre: descanso (acostarse encima)".
export const servesText = s => (s.serves || []).map(({ need, how }) => `${need}${USOS[how] ? ` (${USOS[how].desc})` : ""}`).join(", ");
