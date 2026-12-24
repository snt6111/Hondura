// Ejército: armas para todos, defensa en grupo, práctica y expediciones contra los pueblos vecinos. Reglas del mundo, sin modelo.
//
// - Armas: la casa guarda un arma por habitante (y escudos y corazas si puede hacerlos); entran en sus reservas, así que el
//   capataz las fabrica, y el que no tiene saca la suya del cofre (needs_near.armas). Los guardias primero.
// - Defensa: con una criatura brava cerca, el mundo hace la cuenta (ganan) con todos los que pueden pelear. Si ganan, a cada
//   uno le marca needs_near.defensa y van juntos; si no, cada uno se esconde como siempre. El rey y el heredero, solo si los atacan.
// - Práctica: un muñeco (dummy) en el cuartel; cuesta tiempo y hambre y sube la habilidad con el arma.
// - Campamentos: un pueblo vecino hostil acampa cerca y cada tanto manda un guerrero. Una expedición lo echa y trae el botín.
//   Es solo contra pueblos vecinos y criaturas: las casas de los enanos no se atacan entre sí.
import { WEAPONS, SHIELDS, ARMORS, HELMETS, weaponOf, shieldOf, armorValue } from "./combat.js";
import { kindOf } from "./civs.js";
import { feel } from "./mood.js";

export const ARMA_MIN = 6;             // daño desde el que algo cuenta como arma de verdad
export const DEFENSA_R = 12;           // hasta dónde se juntan para defender
export const RIESGO_MAX = 0.5;         // pelean si al más golpeado le queda la mitad de la salud
export const PRACTICA_CADA = 2 * 144, PRACTICA_TICKS = 10, PRACTICA_XP = 5, PRACTICA_HAMBRE = 8;
export const CAMPAMENTO_REL = 40;      // con una relación más baja que esto, un pueblo puede acampar
export const CAMPAMENTO_CADA = 6 * 144, CAMPAMENTO_GENTE = 3, CAMPAMENTO_MANDA = 4 * 144;
export const EXPEDICION_CADA = 3 * 144, EXPEDICION_MIN = 2, EXPEDICION_MAX = 4, EXPEDICION_COMIDA = 2, EXPEDICION_LEJOS = 60, JUNTA_TICKS = 30, EXPEDICION_TICKS = 2 * 144;

const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const vivos = (w, f) => f.members.map(id => w.agents[id]).filter(a => a?.alive);

// ---------- armas ----------
// Lo que ocupa cada lugar del cuerpo y cuánto vale. Lo que la casa intenta tener, de mejor a peor.
const LUGARES = {
  arma: { tabla: WEAPONS, vale: x => x.range ? 0 : x.dmg, min: ARMA_MIN, hacer: ["iron_spear", "bronze_spear", "spear"] },
  escudo: { tabla: SHIELDS, vale: x => x.block * 100, min: 1, hacer: ["wood_shield"] },
  coraza: { tabla: ARMORS, vale: x => x, min: 1, hacer: ["leather_armor", "hide_armor"] },
  casco: { tabla: HELMETS, vale: x => x, min: 1, hacer: ["hide_cap"] },
};
const mejor = (inv, L) => Math.max(0, ...Object.keys(L.tabla).filter(k => inv[k] > 0).map(k => L.vale(L.tabla[k])));
export const armado = a => mejor(a.inventory, LUGARES.arma) >= ARMA_MIN;
// Reservas de la casa: por cada lugar, uno por habitante, contando lo que ya llevan puesto. Solo lo que se puede hacer ahora:
// los metales y cueros, si están en un cofre (nadie sale a buscarlos por esto).
export function reservaArmas(w, f) {
  const out = [], gente = vivos(w, f), cofres = w.fortressChests(f).map(([, it]) => it), hay = i => cofres.reduce((n, it) => n + (it[i] || 0), 0), st = w.stationsOf(f);
  for (const [lugar, L] of Object.entries(LUGARES)) {
    const tienen = gente.filter(a => mejor(a.inventory, L) >= L.min).length;
    const guardados = Object.keys(L.tabla).filter(k => L.vale(L.tabla[k]) >= L.min).reduce((n, k) => n + hay(k), 0);
    if (tienen + guardados >= gente.length) continue;
    const item = L.hacer.find(k => {
      const r = w.recipes[k];
      return r && (!r.station || st[r.station]) && Object.entries(r.in).every(([i, q]) => ["wood", "stone", "plank"].includes(i) || hay(i) >= q);
    });
    if (item) out.push({ need: "defensa", item, have: tienen + guardados, want: gente.length, desc: `${lugar} para cada uno` });
  }
  return out;
}
// Con todos armados y la herrería lista, la casa cambia de a una las armas flojas por una de metal. Cuesta el mineral y el
// carbón que también piden las herramientas, así que va al final de las reservas: primero lo que salva y lo que hace crecer.
export function mejoraArmas(w, f) {
  const L = LUGARES.arma, gente = vivos(w, f), st = w.stationsOf(f), item = "iron_spear", v = L.vale(L.tabla[item]);
  if (!st.forge || !st.kiln || !gente.length || gente.some(a => !armado(a))) return null;
  const have = gente.filter(a => mejor(a.inventory, L) >= v).length
    + w.fortressChests(f).reduce((n, [, it]) => n + Object.keys(L.tabla).reduce((m, k) => m + (L.vale(L.tabla[k]) >= v ? it[k] || 0 : 0), 0), 0);
  return have < gente.length ? { need: "defensa", item, have, want: have + 1, desc: "cambiar un arma floja por una de metal" } : null;
}
// Lo que le falta y está en un cofre de su casa. Los guardias eligen primero.
export function armasPara(w, a) {
  const f = w.fortressOf(a);
  if (!f) return null;
  let best = null;
  for (const [k, it] of w.fortressChests(f)) {
    const [x, y] = k.split(",").map(Number), dist = w.colDist(a, { x, y });
    if (dist > 40) continue;
    for (const L of Object.values(LUGARES)) {
      const yo = mejor(a.inventory, L);
      const item = Object.keys(L.tabla).filter(i => it[i] > 0 && L.vale(L.tabla[i]) >= L.min && L.vale(L.tabla[i]) > yo).sort((p, q) => L.vale(L.tabla[q]) - L.vale(L.tabla[p]))[0];
      if (!item) continue;
      if (f.roles[a.id] !== "guardia" && vivos(w, f).filter(o => o !== a && f.roles[o.id] === "guardia" && mejor(o.inventory, L) < L.vale(L.tabla[item])).length >= it[item]) continue;
      if (!best || dist < best.dist) best = { type: item, x, y, dist, use: [...(dist > 1 ? [{ action: "move_to", args: { x, y } }] : []), { action: "withdraw", args: { item, qty: 1 } }] };
    }
  }
  return best;
}

// ---------- defensa en grupo ----------
const puedePelear = a => a.alive && a.health >= 50 && a.energy >= 15 && !a.crisis;
const golpe = (a, s, n) => Math.max(1, 3 + (WEAPONS[weaponOf(a)]?.dmg || 0) + (n - 1) * 2 - s.def);
// ¿Ganan entre todos? Cuenta gruesa: cuántos ticks tardan en matarlas y cuánto recibe el más flojo mientras tanto.
export function ganan(w, gente, criaturas) {
  if (!gente.length) return false;
  let recibe = 0, quedan = criaturas.map(c => ({ c, s: w.speciesOf(c) })).sort((p, q) => p.c.hp - q.c.hp);
  while (quedan.length) {
    const { c, s } = quedan[0], ticks = Math.ceil(c.hp / gente.reduce((n, a) => n + golpe(a, s, gente.length), 0)) + 1;
    recibe += ticks * quedan.reduce((n, q) => n + Math.max(1, q.s.atk + 1 - Math.min(...gente.map(armorValue)) + 3 * (q.s.venom || 0)) * Math.max(1, q.s.speed), 0);
    quedan = quedan.slice(1);
  }
  return recibe <= gente.reduce((n, a) => n + a.health, 0) * RIESGO_MAX * (gente.length > 1 ? 0.6 : 1) && recibe <= Math.min(...gente.map(a => a.health)) * (gente.length > 1 ? 1.2 : RIESGO_MAX);
}
const bravasCerca = (w, p, r) => Object.values(w.creatures).filter(c => !c.asleep && !c.owner && w.visible(c) && w.speciesOf(c).aggro >= 1 && !w.speciesOf(c).tame && w.colDist(c, p) <= r && w.mismoPiso(c, p));
// La criatura que le toca pelear ahora, o null.
export function defensaPara(w, a) {
  const f = w.fortressOf(a), ex = f?.expedicion, enEx = ex?.fase === "marcha" && ex.gente.includes(a.id);
  if (!puedePelear(a)) return null;
  const rol = f && f.roles[a.id], cuidado = rol === "cabecilla" || rol === "heredero";
  const c = bravasCerca(w, a, cuidado ? 3 : DEFENSA_R).filter(c => enEx || c.target || cheb(c, a) <= 5 || (f && w.inTerritory(f, c)))
    .sort((p, q) => cheb(p, a) - cheb(q, a))[0];
  if (!c) return null;
  const amigos = Object.values(w.agents).filter(o => puedePelear(o) && (o === a || (f && o.fortress === f.key && armado(o) && !["cabecilla", "heredero"].includes(f.roles[o.id]))) && w.mismoPiso(o, c) && cheb(o, c) <= DEFENSA_R);
  const suyas = bravasCerca(w, c, 4);
  if (!ganan(w, amigos, suyas)) return null;
  return { type: w.speciesOf(c).title, x: c.x, y: c.y, dist: cheb(a, c), use: [{ action: "attack", args: { target: c.id } }] };
}

// ---------- práctica ----------
export const quiereP = (w, a) => armado(a) && !a.wounds?.length && a.hunger < 50 && a.energy > 40 && !w.isNight && (a.practica ?? -1e9) + PRACTICA_CADA <= w.tick;

// ---------- campamentos ----------
export const guerrerosDe = (w, camp) => Object.values(w.creatures).filter(c => c.camp === camp.id);
export const campamentoCerca = (w, f) => (w.campamentos || []).filter(c => w.colDist(c, f) <= EXPEDICION_LEJOS).sort((p, q) => w.colDist(p, f) - w.colDist(q, f))[0] || null;
// Una vez por día y por fortaleza: un pueblo que se lleva mal acampa cerca (uno por pueblo). Después manda guerreros de a uno.
export function campamentosDay(w, rnd = Math.random) {
  w.campamentos ||= [];
  for (const camp of w.campamentos) {
    if (w.tick - camp.mando < CAMPAMENTO_MANDA) continue;
    const f = w.fortresses[camp.contra], c = guerrerosDe(w, camp)[0];
    camp.mando = w.tick;
    if (!f || !vivos(w, f).length || !c) continue;
    delete c.lair; c.goal = { x: f.x, y: f.y };
    w.tellFortress(f, `Un guerrero del campamento de ${camp.name} viene hacia ${f.name}.`);
    w.emit("raid", `Un guerrero de ${camp.name} salió de su campamento hacia ${f.name}.`, { fortress: f.key });
    const p = w.randomNear(camp, 2, rnd); if (p) nuevoGuerrero(w, camp, p); // lo reemplaza otro
  }
  for (const f of Object.values(w.fortresses)) {
    if (!f.etapa || !vivos(w, f).length || w.tick - (f.ultimoCamp ?? 0) < CAMPAMENTO_CADA) continue;
    const civ = w.civs.filter(c => w.relation(f, c) < CAMPAMENTO_REL && !w.campamentos.some(k => k.civ === c.id)).sort((p, q) => w.relation(f, p) - w.relation(f, q))[0];
    if (!civ) continue;
    const p = w.randomNear({ x: f.x, y: f.y }, 45, rnd, 28);
    if (!p || Object.values(w.fortresses).some(o => vivos(w, o).length && w.colDist(o, p) < 25)) continue;
    acampar(w, f, civ, p, rnd);
  }
}
function nuevoGuerrero(w, camp, p) { const sp = w.species.findIndex(x => x.civ === camp.civ); if (sp >= 0) w.spawnCreature(sp, p.x, p.y, { camp: camp.id, lair: { x: camp.x, y: camp.y } }); }
export function acampar(w, f, civ, p, rnd = Math.random) {
  const camp = { id: `k${w.tick}-${civ.id}`, civ: civ.id, name: civ.name, x: p.x, y: p.y, contra: f.key, desde: w.tick, mando: w.tick };
  (w.campamentos ||= []).push(camp); f.ultimoCamp = w.tick;
  for (let i = 0; i < CAMPAMENTO_GENTE; i++) { const q = w.randomNear(p, 2, rnd); if (q) nuevoGuerrero(w, camp, q); }
  const text = `${civ.name} acampó en (${p.x},${p.y}), a ${w.colDist(p, f)} casillas de ${f.name}: ${CAMPAMENTO_GENTE} guerreros.`;
  w.tellFortress(f, text); w.fortressLog(f, text); w.emit("campamento", text, { fortress: f.key });
  return camp;
}

// ---------- expediciones ----------
// Los que pueden ir: armados, sanos, y que no sean el cabecilla ni el heredero. Siempre queda alguien en la casa.
export function tropa(w, f) {
  const g = vivos(w, f).filter(a => armado(a) && a.health >= 70 && a.energy >= 40 && a.hunger < 60 && !(a.wounds || []).length && !["cabecilla", "heredero"].includes(f.roles[a.id]) && w.mismoPiso(a, f));
  return g.sort((a, b) => (f.roles[b.id] === "guardia") - (f.roles[a.id] === "guardia") || b.health - a.health).slice(0, Math.min(EXPEDICION_MAX, vivos(w, f).length - 1));
}
const enemigos = (w, o) => o.camp ? (w.campamentos || []).filter(c => c.id === o.camp).flatMap(c => guerrerosDe(w, c).filter(g => cheb(g, c) <= 10)) : [w.creatures[o.criatura]].filter(Boolean);
// contra: el nombre de un pueblo con campamento, o el id de una criatura brava. Devuelve { falta } o { obj, gente }.
export function puedeSalir(w, f, contra) {
  if (f.expedicion) return { falta: "ya hay una expedición en marcha" };
  const q = String(contra || "").trim().toLowerCase(), otra = q && Object.values(w.fortresses).find(o => o.name.toLowerCase() === q);
  if (otra) return { falta: `${otra.name} es una casa de enanos: el ejército sale solo contra pueblos vecinos y criaturas` };
  const camp = q ? (w.campamentos || []).find(c => c.name.toLowerCase() === q) : campamentoCerca(w, f), cr = !camp && q && w.creatures[contra];
  if (!camp && !(cr && w.visible(cr) && !cr.owner && !w.speciesOf(cr).tame && w.mismoPiso(cr, f))) return { falta: q ? `no hay ningún campamento ni criatura brava a la vista que se llame «${contra}»` : "no hay ningún campamento enemigo cerca" };
  const obj = camp ? { camp: camp.id, x: camp.x, y: camp.y, name: `el campamento de ${camp.name}` } : { criatura: cr.id, x: cr.x, y: cr.y, name: w.speciesOf(cr).title };
  if (w.colDist(obj, f) > EXPEDICION_LEJOS) return { falta: `${obj.name} está a más de ${EXPEDICION_LEJOS} casillas` };
  const espera = (f.ultimaExp ?? -1e9) + EXPEDICION_CADA - w.tick;
  if (espera > 0) return { falta: `la tropa descansa: esperá ${Math.ceil(espera / 144)} días` };
  const gente = tropa(w, f);
  if (gente.length < EXPEDICION_MIN) return { falta: `hacen falta ${EXPEDICION_MIN} con arma, sanos y descansados, y hay ${gente.length}: que hagan spear` };
  if (!ganan(w, gente, enemigos(w, obj))) return { falta: `${gente.length} no alcanzan contra ${obj.name}: más gente, mejores armas o práctica en el cuartel` };
  const pide = gente.length * EXPEDICION_COMIDA;
  if (w.storedFood(f) < pide) return { falta: `hacen falta ${pide} de comida guardada para el viaje` };
  return { obj, gente };
}
export function salir(w, f, { obj, gente }, por) {
  f.expedicion = { ...obj, gente: gente.map(a => a.id), fase: "junta", desde: w.tick, por }; f.ultimaExp = w.tick;
  for (const a of gente) { const c = w.takeStoredFood(f, EXPEDICION_COMIDA); for (const [i, n] of Object.entries(c || {})) a.inventory[i] = (a.inventory[i] || 0) + n; }
  const text = `Sale una expedición contra ${obj.name}: ${gente.map(a => a.name).join(", ")}.`;
  w.fortressLog(f, text); w.tellFortress(f, text); w.emit("expedicion", text, { fortress: f.key });
}
// El paso que le toca a cada uno en la expedición.
export function expedicionPara(w, a) {
  const f = w.fortressOf(a), e = f?.expedicion;
  if (!e?.gente.includes(a.id)) return null;
  const p = e.fase === "marcha" ? e : f, d = w.colDist(a, p);
  if (d <= 3) return { type: "expedicion", x: a.x, y: a.y, dist: 0, use: [] };
  const n = Math.min(1, 25 / d), x = Math.round(a.x + (p.x - a.x) * n), y = Math.round(a.y + (p.y - a.y) * n);
  const l = w.nearest({ x, y }, (i, j) => w.passable(i, j) && !w.occupied(i, j), false, 6) || { x, y };
  return { type: "expedicion", x: l.x, y: l.y, dist: d, use: [{ action: "move_to", args: { x: l.x, y: l.y } }] };
}
function terminar(w, f, text, animo) {
  const e = f.expedicion;
  for (const id of e.gente) if (w.agents[id]?.alive) feel(w.agents[id], animo > 0 ? "volvió de una expedición ganada" : "la expedición salió mal", animo, w.tick + 3 * 144);
  f.expedicion = null; f.ultimaExp = w.tick;
  w.fortressLog(f, text); w.emit("expedicion", text, { fortress: f.key });
}
function victoria(w, f, e, van) {
  const camp = e.camp && (w.campamentos || []).find(c => c.id === e.camp);
  for (const a of van) a.renown += 3;
  f.honor = (f.honor || 0) + (camp ? 20 : 8);
  if (!camp) { e.fase = "vuelta"; e.gano = `La expedición mató a ${e.name}.`; return; }
  // el botín del campamento: lo que ese pueblo vende
  const botin = Object.entries(kindOf(w.civs.find(c => c.id === camp.civ)).sells);
  botin.forEach(([it, n], i) => { const a = van[i % van.length]; a.inventory[it] = (a.inventory[it] || 0) + n; });
  w.campamentos = w.campamentos.filter(c => c !== camp);
  for (const c of guerrerosDe(w, camp)) { delete c.camp; delete c.lair; }
  if (f.tribute?.civ === camp.civ) delete f.tribute;
  const civ = w.civs.find(c => c.id === camp.civ); if (w.relation(f, civ) < CAMPAMENTO_REL) w.changeRelation(f, civ, 8); // aprenden a respetarla
  e.fase = "vuelta"; e.gano = `La expedición tomó el campamento de ${camp.name} y trajo ${botin.map(([it, n]) => `${n} ${it}`).join(", ")}.`;
}
// Cada 6 ticks, por fortaleza.
export function ejercitoStep(w, f) {
  let e = f.expedicion;
  if (!e) {
    // sola, de mañana, la casa sale contra un campamento que la amenaza; el rey también puede mandarla cuando quiera (expedicion)
    const hora = w.tick % 144;
    if (hora >= 42 && hora < 66 && campamentoCerca(w, f)?.contra === f.key) { const p = puedeSalir(w, f); if (!p.falta) salir(w, f, p, "defensa"); }
    return;
  }
  const van = e.gente.map(id => w.agents[id]).filter(a => a?.alive);
  e.gente = van.map(a => a.id);
  if (!van.length) return terminar(w, f, `Nadie volvió de la expedición contra ${e.name}.`, -8);
  if (e.fase === "junta") {
    const listos = van.filter(a => w.colDist(a, f) <= 6);
    if (listos.length === van.length || (w.tick - e.desde > JUNTA_TICKS && listos.length >= EXPEDICION_MIN)) { e.gente = listos.map(a => a.id); e.fase = "marcha"; }
    else if (w.tick - e.desde > JUNTA_TICKS) terminar(w, f, `La expedición contra ${e.name} no salió: no se juntaron.`, -2);
    return;
  }
  if (e.fase === "marcha") {
    const quedan = enemigos(w, e);
    if (e.criatura && quedan[0]) { e.x = quedan[0].x; e.y = quedan[0].y; }
    if (!quedan.length) return victoria(w, f, e, van);
    const sanos = van.filter(a => a.health >= 45);
    if (sanos.length < EXPEDICION_MIN || w.tick - e.desde > EXPEDICION_TICKS || !ganan(w, sanos, quedan)) { e.fase = "vuelta"; e.gano = null; for (const a of van) if (a.task?.type === "fight") a.task = null; }
    return;
  }
  if (van.every(a => w.colDist(a, f) <= 10) || w.tick - e.desde > EXPEDICION_TICKS * 1.5) terminar(w, f, e.gano ? `${e.gano} Volvieron ${van.map(a => a.name).join(", ")}.` : `La expedición contra ${e.name} se retiró.`, e.gano ? 10 : -5);
}
// Lo que lee el que manda, en una línea.
export function ejercitoView(w, f) {
  const g = vivos(w, f), c = campamentoCerca(w, f), e = f.expedicion;
  const p = c && !e && puedeSalir(w, f, c.name);
  return `${g.filter(armado).length} de ${g.length} con arma${e ? `; expedición contra ${e.name} (${e.fase})` : ""}${c && !e ? `; campamento de ${c.name} en (${c.x},${c.y}), ${guerrerosDe(w, c).length} guerreros: ${p.falta ? `no podés salir, ${p.falta}` : "podés mandar expedicion"}` : ""}`;
}
