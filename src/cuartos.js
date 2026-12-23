// Cuartos, planos y etapas: lo que convierte muebles sueltos en una fortaleza. Reglas del mundo, sin llamadas al modelo.
//
// - Cuarto: un espacio cerrado por paredes o roca, con al menos una puerta. Lo que tiene adentro dice qué es (CUARTOS) y
//   cada tipo declara qué da (campo da). El mundo lee esos números en un solo lugar (roomEffect): un cuarto nuevo se suma
//   agregando una fila acá, sin código aparte.
// - Plano: dónde va cada pieza de una obra. Lo elige el rey (acción plano) o, si no eligió nada, la casa según lo que le
//   falta (neededPlan). El mundo reparte las piezas que faltan (my_fortress.work) y cualquier miembro las levanta: el
//   capataz no sabe de dormitorios ni de murallas. Si una criatura rompe una pieza, vuelve a faltar y se repara sola.
// - Etapa: aldea, villa, fortaleza y reino. Cada una pide cosas y da lugar para más gente y más territorio.
//
// Costo: levantar un cuarto de 3×3 lleva unas 30 de piedra y 2 tablones más los muebles, y ese tiempo no se junta comida.

export const ROOM_MAX = 40; // casillas de adentro; más grande que eso es un patio, no un cuarto

// has: con cualquiera de estos muebles es ese tipo (el primero que coincide manda). use: lo que lee el enano.
// da: descanso (la cama rinde), animo (se suma al comer o rezar ahí), conserva (cuánto se pudre la comida), trabajo (ritmo al fabricar).
export const CUARTOS = {
  dormitorio: { has: ["bed"], use: "la cama rinde el doble y su lugar cuenta para que llegue gente", da: { descanso: true } },
  sala: { has: ["table", "altar"], use: "comer o rezar ahí levanta más el ánimo", da: { animo: 4 } },
  taller: { has: ["workshop", "forge", "kiln", "smelter", "loom", "tannery"], use: "se fabrica un 15 % más rápido", da: { trabajo: 1.15 } },
  deposito: { has: ["chest"], use: "la comida guardada se pudre a la mitad", da: { conserva: 0.5 } },
};

// Planos. muebles: [estructura, dx, dy] desde el centro. anillo: muralla alrededor del centro de la fortaleza.
export const PLANOS = {
  dormitorio: { use: "cuarto cerrado con 6 camas", muebles: [["bed", -1, -1], ["bed", 1, -1], ["bed", -1, 0], ["bed", 1, 0], ["bed", -1, 1], ["bed", 1, 1]] },
  deposito: { use: "cuarto cerrado con 2 cofres", muebles: [["chest", -1, -1], ["chest", 1, 1]] },
  sala: { use: "cuarto cerrado con mesa, altar y fogón", muebles: [["table", -1, -1], ["altar", 1, -1], ["campfire", 1, 1]] },
  taller: { use: "cuarto cerrado con taller y telar", muebles: [["workshop", -1, -1], ["loom", 1, 1]] },
  muralla: { use: "muro con 4 puertas alrededor de toda la casa", anillo: true, muebles: [] },
};
export const CAMAS_POR_DORMITORIO = PLANOS.dormitorio.muebles.length;
export const MURALLA_R = 9;     // la muralla va a esta distancia del centro (el territorio arranca en 10)
export const PLANO_MAX_R = 6;   // el centro de un cuarto, a esta distancia del centro si hay lugar: entra dentro de la muralla
export const PIEZAS_POR_VIAJE = 4;
export const MAX_OBRAS = 3;     // obras sin terminar a la vez
export const REINTENTO = 144;   // si no hay lugar para un plano, se vuelve a buscar al día

// Etapas del pueblo, de menor a mayor. pide(e): e = { cuartos: {tipo: n}, muralla, miembros, renombre }.
export const ETAPAS = [
  { name: "aldea", max: 8, radio: 0, falta: () => null },
  { name: "villa", max: 8, radio: 1, falta: e => !e.cuartos.dormitorio ? "un dormitorio cerrado" : !e.cuartos.deposito ? "un depósito cerrado" : null },
  { name: "fortaleza", max: 10, radio: 2, falta: e => !e.cuartos.sala ? "una sala cerrada" : !e.muralla ? "la muralla completa" : null },
  { name: "reino", max: 12, radio: 3, falta: e => e.miembros < 10 ? `10 miembros (hay ${e.miembros})` : e.renombre < 60 ? `60 de renombre (hay ${e.renombre})` : null },
];
export const MIEMBROS_MAX = Math.max(...ETAPAS.map(e => e.max));

const DIR8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const MACIZO = new Set(["rock", "wet_rock", "ore", "copper_ore", "tin_ore", "coal_seam", "silver_ore", "gem_vein", "bedrock"]);
const PLANTAS = new Set(["tree", "bush"]); // hay que sacarlas (dig) antes de construir ahí
const LADOS = [[0, 1], [1, 0], [0, -1], [-1, 0]];

// El cuarto en el que está (x, y), o null si no está cerrado. Se mira en 8 direcciones porque así se camina: una esquina
// abierta deja pasar. El agua, los árboles y las escaleras no cierran nada (se cruzan, se talan o se usan).
export function roomAt(w, x, y) {
  const S = w.structureDefs, seen = new Set([w.key(x, y)]), q = [[x, y]], cells = [], doors = new Set(), items = {};
  while (q.length) {
    const [cx, cy] = q.pop();
    const st = w.structureAt(cx, cy);
    if (st?.type === "stairs" || st?.type === "stairs_up" || (st && st.type === "door" && cells.length === 0)) return null;
    if (!st && MACIZO.has(w.tile(cx, cy))) return null;
    cells.push([cx, cy]);
    if (cells.length > ROOM_MAX) return null;
    if (st) items[st.type] = (items[st.type] || 0) + 1;
    for (const [dx, dy] of DIR8) {
      const nx = cx + dx, ny = cy + dy, k = w.key(nx, ny);
      if (seen.has(k)) continue;
      seen.add(k);
      if (!w.inBounds(nx, ny)) return null;
      const s = w.structureAt(nx, ny);
      if (s) {
        if (s.type === "door") { doors.add(k); continue; }
        if (!S[s.type].passable) { items[s.type] = (items[s.type] || 0) + 1; continue; }
      } else {
        const t = w.tile(nx, ny);
        if (MACIZO.has(t)) continue;
        if (!w.passable(nx, ny)) return null;
      }
      q.push([nx, ny]);
    }
  }
  if (!doors.size) return null;
  const type = Object.keys(CUARTOS).find(k => CUARTOS[k].has.some(h => items[h])) || null;
  return { type, cells, doors: [...doors], items };
}

// Lo que da el cuarto donde está (x, y) para un efecto (descanso, animo, conserva, trabajo), o undefined.
export function roomEffect(w, x, y, effect) {
  const r = roomAt(w, x, y);
  if (!r) return undefined;
  for (const [k, c] of Object.entries(CUARTOS)) if (c.da[effect] !== undefined && c.has.some(h => r.items[h])) return c.da[effect];
  return undefined;
}

// Los cuartos con función de una fortaleza, sin repetir.
export function roomsOf(w, f) {
  const out = [], seen = new Set(), muebles = new Set(Object.values(CUARTOS).flatMap(c => c.has));
  for (const [k, s] of Object.entries(w.structures)) {
    if (!muebles.has(s.type) || seen.has(k)) continue;
    const [x, y] = k.split(",").map(Number);
    if (!w.inTerritory(f, { x, y })) continue;
    // un mueble que no se pisa (altar) se mira desde una casilla de al lado
    const from = w.structureDefs[s.type].passable ? [[0, 0]] : DIR8;
    for (const [dx, dy] of from) {
      if (!w.passable(x + dx, y + dy) || w.structureAt(x + dx, y + dy)?.type === "door") continue;
      const r = roomAt(w, x + dx, y + dy);
      if (!r) continue;
      const id = r.cells.map(c => c.join()).sort()[0];
      for (const c of r.cells) seen.add(c.join());
      if (!out.some(o => o.id === id)) out.push({ id, ...r });
      break;
    }
  }
  return out;
}
export const bedsIndoors = rooms => rooms.reduce((n, r) => n + (r.items.bed || 0), 0);

// ---------- planos ----------
// Todas las casillas de un plano: { x, y, pieza } (pieza: estructura, o null si tiene que quedar libre).
export function cellsOf(f, p) {
  const out = [];
  if (PLANOS[p.kind].anillo) {
    for (let dy = -p.r; dy <= p.r; dy++) for (let dx = -p.r; dx <= p.r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== p.r) continue;
      const x = p.x + dx, y = p.y + dy;
      out.push({ x, y, pieza: p.doors.includes(`${x},${y}`) ? "door" : "wall" });
    }
    // en orden alrededor, para que la muralla crezca seguida y no de a bloques sueltos
    return out.sort((a, b) => Math.atan2(a.y - p.y, a.x - p.x) - Math.atan2(b.y - p.y, b.x - p.x));
  }
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = p.x + dx, y = p.y + dy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) === 2) out.push({ x, y, pieza: p.doors.includes(`${x},${y}`) ? "door" : "wall" });
    else out.push({ x, y, pieza: PLANOS[p.kind].muebles.find(m => m[1] === dx && m[2] === dy)?.[0] || null });
  }
  return out;
}

// Lo que falta de un plano, en orden de obra: primero cavar, después muros y puerta, y al final los muebles.
export function missingOf(w, f, p) {
  const dig = [], shell = [], inside = [];
  for (const c of cellsOf(f, p)) {
    const s = w.structureAt(c.x, c.y), t = w.tile(c.x, c.y), roca = !s && MACIZO.has(t), planta = !s && PLANTAS.has(t) && (c.pieza || t === "tree");
    const borde = c.pieza === "wall" || c.pieza === "door";
    if (planta) { dig.push({ do: "dig", x: c.x, y: c.y }); continue; }
    if (c.pieza === "wall") { if (roca || (s && !w.structureDefs[s.type].passable) || (!s && !w.passable(c.x, c.y))) continue; }
    if (s?.type === c.pieza) continue;
    if (roca) { dig.push({ do: "dig", x: c.x, y: c.y }); continue; }
    if (!c.pieza || s || !w.passable(c.x, c.y)) continue; // ocupada por otra cosa: esa pieza se saltea
    (borde ? shell : inside).push({ do: c.pieza, x: c.x, y: c.y });
  }
  return [...dig, ...shell, ...inside];
}

// ¿Esa casilla está guardada para una obra de la casa y no para esta estructura? Lo que se apoya en el lugar de un muro o tapa
// una puerta deja el cuarto abierto para siempre. Los muebles de un cuarto sí pueden ir en sus lugares libres.
export function reservada(f, x, y, structure) {
  const mueble = Object.values(CUARTOS).some(c => c.has.includes(structure));
  return (f.planos || []).some(p => {
    const c = cellsOf(f, p).find(c => c.x === x && c.y === y);
    if (c) return c.pieza ? c.pieza !== structure : !mueble;
    return structure !== "wall" && p.doors.some(k => { const [dx, dy] = k.split(",").map(Number); return Math.abs(dx - x) + Math.abs(dy - y) === 1; });
  });
}

// Busca dónde poner un plano. Devuelve el plano o null si no hay lugar.
export function placePlan(w, f, kind) {
  const def = PLANOS[kind];
  if (def.anillo) {
    const doors = [];
    for (const [lx, ly] of LADOS) {
      // la puerta de cada lado, en la casilla libre más cercana a la mitad que tenga paso de los dos lados
      for (let i = 0; i < MURALLA_R * 2 - 1; i++) {
        const o = (i % 2 ? 1 : -1) * Math.ceil(i / 2), x = f.x + lx * MURALLA_R + ly * o, y = f.y + ly * MURALLA_R + lx * o;
        if (w.inBounds(x, y) && !w.structureAt(x, y) && w.passable(x, y) && w.passable(x + lx, y + ly) && w.passable(x - lx, y - ly)) { doors.push(`${x},${y}`); break; }
      }
    }
    const p = { kind, x: f.x, y: f.y, r: MURALLA_R, doors };
    return doors.length && quedaAbierto(w, f, p) ? p : null;
  }
  const taken = new Set([w.key(f.x, f.y)]);
  const muros = new Set(); // dos cuartos pegados comparten la pared
  for (const p of f.planos || []) {
    if (PLANOS[p.kind].anillo) continue;
    for (const c of cellsOf(f, p)) { taken.add(w.key(c.x, c.y)); if (c.pieza === "wall") muros.add(w.key(c.x, c.y)); }
    for (const k of p.doors) { const [x, y] = k.split(",").map(Number); for (const [dx, dy] of DIR8) taken.add(w.key(x + dx, y + dy)); } // el paso de la puerta queda libre
  }
  // adentro de la muralla si se puede; si el terreno no deja (agua, vetas), en el resto del territorio
  return lugarCuarto(w, f, kind, PLANO_MAX_R, taken, muros) || lugarCuarto(w, f, kind, w.radiusOf(f) - 2, taken, muros);
}

// El mejor lugar para un cuarto con el centro a R casillas o menos del de la casa: cerca, con poco muro y poco para cavar.
function lugarCuarto(w, f, kind, R, taken, muros) {
  const lugares = [];
  for (let cy = f.y - R; cy <= f.y + R; cy++) for (let cx = f.x - R; cx <= f.x + R; cx++) {
    let ok = true, walls = 0, digs = 0;
    for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2 && ok; dx++) {
      const x = cx + dx, y = cy + dy, t = w.inBounds(x, y) ? w.tile(x, y) : "sky", edge = Math.max(Math.abs(dx), Math.abs(dy)) === 2;
      if (Math.max(Math.abs(x - f.x), Math.abs(y - f.y)) === MURALLA_R) { ok = false; continue; } // ese lugar es de la muralla
      if (edge && muros.has(w.key(x, y)) && w.inTerritory(f, { x, y })) continue;
      if (taken.has(w.key(x, y)) || w.structureAt(x, y) || !w.inTerritory(f, { x, y })) ok = false;
      else if (t === "rock") { if (!edge) digs++; }
      else if (PLANTAS.has(t)) { digs++; if (edge) walls++; }
      else if (!w.passable(x, y) || t === "puddle" || t === "marsh") ok = false;
      else if (edge) walls++;
    }
    if (!ok) continue;
    for (const [lx, ly] of LADOS) {
      const x = cx + lx * 2, y = cy + ly * 2, fx = x + lx, fy = y + ly;
      if (muros.has(w.key(x, y))) continue; // la puerta no va en la pared compartida
      if (!w.passable(fx, fy) || w.structureAt(fx, fy) || taken.has(w.key(fx, fy))) continue;
      const score = Math.max(Math.abs(cx - f.x), Math.abs(cy - f.y)) + walls * 0.3 + digs * 0.2 + (w.tile(x, y) === "rock" ? 1 : 0) + Math.max(Math.abs(fx - f.x), Math.abs(fy - f.y)) * 0.1;
      lugares.push({ score, p: { kind, x: cx, y: cy, r: 2, doors: [w.key(x, y)] } });
    }
  }
  return lugares.sort((a, b) => a.score - b.score).slice(0, 60).find(l => quedaAbierto(w, f, l.p))?.p || null;
}

// Con ese plano levantado, ¿se puede salir desde el centro y desde la puerta de cada cuarto? Entre los muros, el agua y otro
// cuarto puede quedar un bolsillo cerrado, y el que vive ahí no llega a su cama ni al cofre.
export function quedaAbierto(w, f, nuevo) {
  const obras = [...(f.planos || []), nuevo], muro = new Set(), frentes = [], LEJOS = MURALLA_R + 5;
  for (const p of obras) {
    for (const c of cellsOf(f, p)) if (c.pieza === "wall") muro.add(w.key(c.x, c.y));
    if (!PLANOS[p.kind].anillo) for (const k of p.doors) {
      const [x, y] = k.split(",").map(Number);
      frentes.push([x + Math.sign(x - p.x), y + Math.sign(y - p.y)]);
    }
  }
  const pasa = (x, y) => w.inBounds(x, y) && !muro.has(w.key(x, y)) && (w.passable(x, y) || PLANTAS.has(w.tile(x, y)));
  const sale = (x0, y0) => {
    const seen = new Set([w.key(x0, y0)]), q = [[x0, y0]];
    while (q.length) {
      const [x, y] = q.pop();
      if (Math.max(Math.abs(x - f.x), Math.abs(y - f.y)) >= LEJOS) return true;
      for (const [dx, dy] of DIR8) {
        const k = w.key(x + dx, y + dy);
        if (!seen.has(k) && pasa(x + dx, y + dy)) { seen.add(k); q.push([x + dx, y + dy]); }
      }
    }
    return false;
  };
  if (pasa(f.x, f.y) && w.passable(f.x, f.y)) frentes.push([f.x, f.y]);
  return frentes.every(([x, y]) => sale(x, y));
}

// Lo que la casa necesita ahora si el rey no eligió nada (o null): camas para todos y una libre, depósito, sala y muralla.
export function neededPlan(w, f, rooms, maxMembers) {
  const has = k => (f.planos || []).some(p => p.kind === k);
  const want = Math.min(maxMembers, f.members.length + 1);
  const beds = Math.max(bedsIndoors(rooms), (f.planos || []).filter(p => p.kind === "dormitorio").length * CAMAS_POR_DORMITORIO);
  const orden = [beds < f.members.length && "dormitorio", !has("deposito") && "deposito", beds < want && "dormitorio", !has("sala") && "sala", !has("muralla") && "muralla"];
  return orden.find(k => k && !((f.sinLugar || {})[k] > w.tick)) || null;
}

// ¿Está completa la muralla? (ninguna pieza que falte)
export const wallDone = (w, f) => (f.planos || []).some(p => PLANOS[p.kind].anillo && !missingOf(w, f, p).length);
