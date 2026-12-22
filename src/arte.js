// Arte: obras sobre lo que pasó de verdad. Reglas del mundo, sin llamadas al modelo.
//
// - Cada obra cuenta un hecho de la crónica de la casa (ASUNTOS) y cada hecho se cuenta una sola vez: sin historia no hay arte.
// - Hay cuatro formas (FORMAS). Las que ocupan un lugar quedan en w.arte["x,y"]; las canciones, en f.canciones.
// - Sale mejor con más habilidad (arte) y con buen ánimo. La calidad decide cuánto levanta el ánimo, cuánto prestigio y renombre da.
// - La casa encarga una cada tanto a su artista, el que más sabe: lo lee en my_fortress.art_work y su capataz la hace solo.
// - Para qué sirve: verla levanta el ánimo (más a los que aparecen en ella); la de un muerto alivia el duelo; una canción
//   anima la fiesta y, cuando se la lleva una caravana, mejora el trato con ese pueblo. Se pierde si cae el muro donde está.
import { feel } from "./mood.js";
import { rollQuality, QUALITY } from "./materials.js";
import { levelOf } from "./skills.js";
import { MACIZO, reservada, roomAt } from "./cuartos.js";

export const FORMAS = {
  grabado: { cost: {}, ticks: 18, use: "en la pared de un cuarto de la casa: lo ven los que duermen o comen ahí" },
  tapiz: { cost: { cloth: 2 }, ticks: 14, use: "tela colgada en un cuarto: levanta el ánimo un poco más que un grabado" },
  escultura: { cost: { stone: 6 }, ticks: 24, use: "piedra tallada en medio de la casa: la que más prestigio da" },
  cancion: { cost: {}, ticks: 10, use: "se canta en las fiestas; las caravanas la llevan a otros pueblos y mejora el trato" },
};
export const ARTE_ANIMO = [2, 4, 6, 9];     // por calidad: común, bueno, excelente, obra maestra
export const ARTE_HONOR = [2, 5, 10, 20];   // prestigio
export const ARTE_CADA = 2 * 144;           // la casa encarga una obra cada tantos ticks
export const VER_DIST = 3;
const MAS = { tapiz: 1, escultura: 1 };     // ánimo de más
const HONOR_X = { escultura: 2 };

// Qué hechos se cuentan. peso: cuál primero. t(m): el título.
export const ASUNTOS = [
  { re: / mató a (.+?), la bestia/, peso: 8, t: m => `La caída de ${m[1]}` },
  { re: / ya es (\S+)\.$/, peso: 6, t: m => `El día que fuimos ${m[1]}` },
  { re: /^(.+?) murió /, peso: 5, t: m => `La muerte de ${m[1]}`, muerte: true },
  { re: /^(.+?) atacó por el tributo/, peso: 5, t: m => `El ataque de ${m[1]}` },
  { re: /^Nació (.+?),/, peso: 4, t: m => `El nacimiento de ${m[1]}` },
  { re: /^(.+?) y (.+?) son pareja/, peso: 4, t: m => `La unión de ${m[1]} ${/^H?I/i.test(m[2]) ? "e" : "y"} ${m[2]}` },
  { re: /^Obra terminada: (sala|muralla|bajada|herreria)/, peso: 3, t: m => `Cuando levantamos la ${m[1]}` },
  { re: /^(.+?) fundó la fortaleza/, peso: 3, t: m => `La fundación de ${m[1]}` },
  { re: /^(.+?) llegó a vivir/, peso: 2, t: m => `La llegada de ${m[1]}` },
  { re: /^Fiesta en la sala/, peso: 1, t: () => "La noche de la fiesta" },
];
export function hechoDe(w, f, sobre = "") {
  const q = String(sobre || "").trim().toLowerCase();
  const out = [];
  for (const e of f.chronicle) {
    if (e.by || e.contado) continue;
    for (const a of ASUNTOS) { const m = a.re.exec(e.text); if (m) { out.push({ e, titulo: a.t(m), muerte: !!a.muerte, peso: a.peso }); break; } }
  }
  const hay = q ? out.filter(h => `${h.titulo} ${h.e.text}`.toLowerCase().includes(q)) : out;
  return hay.sort((a, b) => b.peso - a.peso || b.e.tick - a.e.tick)[0] || null;
}

// ---------- dónde ----------
const LADOS = [[0, -1], [1, 0], [-1, 0], [0, 1]];
const libreDeArte = (w, x, y) => !w.arte?.[w.key(x, y)];
export const esPared = (w, x, y) => { const s = w.structureAt(x, y); return s ? ["wall", "brick_wall"].includes(s.type) : MACIZO.has(w.tile(x, y)); };
// Devuelve { x, y, desde } (desde: dónde se para el artista) o null.
export function lugarArte(w, f, forma) {
  if (forma === "cancion") return { x: null, y: null, desde: null };
  if (forma === "escultura") {
    const l = w.nearest({ x: f.x, y: f.y }, (x, y) => w.passable(x, y) && !w.structureAt(x, y) && libreDeArte(w, x, y) && !["bush", "puddle", "marsh"].includes(w.tile(x, y)) && !roomAt(w, x, y)
      && !reservada(f, x, y, "escultura") && LADOS.every(([dx, dy]) => w.passable(x + dx, y + dy)), false, 8);
    return l && { x: l.x, y: l.y, desde: null };
  }
  // primero la sala, después donde duermen
  const orden = { sala: 0, dormitorio: 1 };
  for (const r of w.roomsOf(f).slice().sort((a, b) => (orden[a.type] ?? 2) - (orden[b.type] ?? 2))) {
    if (r.cells.reduce((n, [x, y]) => n + LADOS.filter(([dx, dy]) => w.arte?.[w.key(x + dx, y + dy)]).length, 0) >= 3) continue; // hasta 3 por cuarto
    for (const [x, y] of r.cells) for (const [dx, dy] of LADOS) if (esPared(w, x + dx, y + dy) && libreDeArte(w, x + dx, y + dy) && w.passable(x, y)) return { x: x + dx, y: y + dy, desde: { x, y } };
  }
  return null;
}
// Por qué no se puede hacer esa obra ahora, o { hecho, lugar }.
export function puedeCrear(w, f, forma, sobre) {
  const hecho = hechoDe(w, f, sobre);
  if (!hecho) return { falta: sobre ? `en la crónica de la casa no hay nada sin contar sobre «${sobre}»` : "no hay nada nuevo en la crónica de la casa para contar: el arte cuenta lo que pasó" };
  const lugar = lugarArte(w, f, forma);
  if (!lugar) return { falta: forma === "escultura" ? "no hay lugar libre cerca del centro de la casa" : "falta una pared libre en un cuarto cerrado (3 obras por cuarto): hagan otro cuarto con plano" };
  return { hecho, lugar };
}

// ---------- el artista y el encargo de la casa ----------
export const nivelArte = a => levelOf(a.skills?.arte?.xp || 0);
export function artistaDe(w, f) {
  return f.members.map(id => w.agents[id]).filter(a => a?.alive && f.roles[a.id] !== "cabecilla" && !(a.wounds || []).length)
    .sort((a, b) => (b.skills?.arte?.xp || 0) - (a.skills?.arte?.xp || 0) || (a.id < b.id ? -1 : 1))[0] || null;
}
// Lo que lee el artista: { forma, cost } cuando la casa quiere una obra y se puede hacer.
export function encargoDe(w, f, agent) {
  if (!f.etapa || w.tick - (f.ultimoArte ?? -1e9) < ARTE_CADA || artistaDe(w, f) !== agent) return null;
  const n = (f.obrasHechas || 0);
  const forma = ["grabado", "cancion", "tapiz", "escultura"].map((_, i, l) => l[(n + i) % 4])
    .find(k => (k !== "tapiz" || w.fabricable(f, "cloth")) && !puedeCrear(w, f, k).falta);
  if (!forma) return null;
  const chest = Object.entries(FORMAS[forma].cost).map(([it, q]) => { const c = w.fortressChests(f).find(([, s]) => s[it] >= q); return c && { x: +c[0].split(",")[0], y: +c[0].split(",")[1], has: { [it]: q } }; })[0];
  return { forma, cost: FORMAS[forma].cost, ...(chest && { chest }) };
}

// ---------- la obra ----------
// El título adentro de una frase: "La muerte de Runa" → "la muerte de Runa"; un nombre propio queda igual.
const enFrase = t => /^(La|El|Cuando) /.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
const LETRA = [
  (t, d) => `Fue el ${d}, y lo cantamos hoy: ${enFrase(t)}. Que nadie lo olvide.`,
  (t, d) => `Bajo esta misma piedra, el ${d}: ${enFrase(t)}. Brindemos otra vez.`,
];
export function terminarObra(w, f, a, t) {
  const nivel = nivelArte(a) + ((a.mood ?? 60) >= 75 ? 1 : 0), calidad = rollQuality(nivel);
  const nombres = Object.values(w.agents).filter(o => t.hecho.text.includes(o.name)).map(o => o.id);
  const obra = { forma: t.forma, titulo: t.hecho.titulo, autor: a.name, autorId: a.id, calidad, sobre: nombres, hecho: t.hecho.text, clock: t.hecho.clock, muerte: t.hecho.muerte || undefined, tick: w.tick, casa: f.key };
  const e = f.chronicle.find(e => e.tick === t.hecho.tick && e.text === t.hecho.text); if (e) e.contado = true;
  if (t.forma === "cancion") {
    obra.letra = LETRA[(f.canciones?.length || 0) % LETRA.length](obra.titulo, String(obra.clock).split(",")[0].toLowerCase());
    (f.canciones ||= []).push(obra); f.canciones = f.canciones.slice(-6);
  } else {
    if (t.forma !== "escultura") obra.pared = true;
    (w.arte ||= {})[w.key(t.tx, t.ty)] = obra;
  }
  f.obrasHechas = (f.obrasHechas || 0) + 1; f.ultimoArte = w.tick;
  f.honor = (f.honor || 0) + ARTE_HONOR[calidad] * (HONOR_X[t.forma] || 1);
  a.renown += 1 + calidad; feel(a, "hizo una obra que va a quedar", 4 + 2 * calidad, w.tick + 3 * 144);
  const text = `${a.name} hizo ${t.forma === "grabado" || t.forma === "tapiz" ? "un" : "una"} ${t.forma}: «${obra.titulo}» (${QUALITY[calidad]}).`;
  w.chronicle(a, text); w.fortressLog(f, text); w.emit("arte", text, { agent: a.id, fortress: f.key });
  return obra;
}
// Alivia el duelo por los que aparecen en una obra sobre una muerte: una sola vez por persona y obra.
function consolar(a, obra) {
  if (!obra.muerte || obra.consolo?.includes(a.id)) return;
  const pena = (a.feelings || []).find(x => x.t.startsWith("murió ") && obra.titulo.endsWith(x.t.slice(6)));
  if (pena) { pena.d = Math.round(pena.d / 2); (obra.consolo ||= []).push(a.id); }
}
export const animoDe = (obra, a) => ARTE_ANIMO[obra.calidad] + (MAS[obra.forma] || 0) + (obra.sobre.includes(a.id) ? 3 : 0);
// Se llama al actualizar el ánimo: la mejor obra que tiene a la vista le levanta el ánimo por un día.
export function verArte(w, a) {
  if (!w.arte || a.task?.type === "sleep") return;
  const cerca = arteCerca(w, a, VER_DIST);
  const mejor = cerca.sort((p, q) => animoDe(q, a) - animoDe(p, a))[0];
  for (const o of cerca) consolar(a, o);
  if (mejor) { feel(a, "vio una obra de arte", animoDe(mejor, a), w.tick + 144); mejor.vistas = (mejor.vistas || 0) + 1; }
}
export function arteCerca(w, a, max) {
  const out = [];
  for (const [k, o] of Object.entries(w.arte || {})) { const [x, y] = k.split(",").map(Number); if (Math.max(Math.abs(x - a.x), Math.abs(y - a.y)) <= max) out.push({ o, x, y }); }
  return max === VER_DIST ? out.map(c => c.o) : out;
}
// Con el ánimo bajo, una obra de su casa es adonde ir (needs_near.animo).
export function arteParaAnimo(w, a) {
  const f = w.fortressOf(a);
  if (!f || (a.feelings || []).some(x => x.t === "vio una obra de arte" && x.until > w.tick)) return null;
  const c = arteCerca(w, a, 40).filter(c => c.o.casa === f.key).map(c => ({ ...c, dist: Math.max(Math.abs(c.x - a.x), Math.abs(c.y - a.y)) })).sort((p, q) => p.dist - q.dist)[0];
  if (!c) return null;
  const pie = c.o.pared ? LADOS.map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy })).find(p => w.passable(p.x, p.y)) : { x: c.x, y: c.y + 1 };
  return pie && w.passable(pie.x, pie.y) ? { type: c.o.forma, x: pie.x, y: pie.y, dist: c.dist, use: c.dist > 2 ? [{ action: "move_to", args: { x: pie.x, y: pie.y } }] : [] } : null;
}

// ---------- canciones ----------
export const mejorCancion = f => (f.canciones || []).slice().sort((a, b) => b.calidad - a.calidad || b.tick - a.tick)[0] || null;
// En la fiesta se canta la mejor. Devuelve una frase para la crónica, o "".
export function cantar(w, f, gente) {
  const c = mejorCancion(f);
  if (!c) return "";
  c.cantada = (c.cantada || 0) + 1;
  for (const a of gente) { feel(a, `cantaron «${c.titulo}»`, animoDe(c, a), w.tick + 2 * 144); consolar(a, c); }
  const autor = w.agents[c.autorId]; if (autor?.alive) autor.renown += 1;
  return ` Cantaron «${c.titulo}», de ${c.autor}.`;
}
// La caravana se lleva una canción que ese pueblo no conoce: mejora el trato.
export function cancionViaja(w, f, civ) {
  const c = (f.canciones || []).find(c => !c.viajo?.includes(civ.id));
  if (!c) return;
  (c.viajo ||= []).push(civ.id); w.changeRelation(f, civ, 2 + 2 * c.calidad);
  const text = `La caravana de ${civ.name} se llevó la canción «${c.titulo}», de ${c.autor}: se llevan un poco mejor.`;
  w.fortressLog(f, text); w.emit("arte", text, { fortress: f.key });
}

// Cada 6 ticks: se pierde lo que quedó sin muro, y lo que estaba donde ahora hay otra cosa.
export function arteStep(w) {
  for (const [k, o] of Object.entries(w.arte || {})) {
    const [x, y] = k.split(",").map(Number);
    if (o.pared ? esPared(w, x, y) : !w.structureAt(x, y)) continue;
    delete w.arte[k];
    const f = w.fortresses[o.casa], text = `Se perdió «${o.titulo}», de ${o.autor}: cayó el muro donde estaba.`;
    if (f) { w.fortressLog(f, text); for (const id of f.members) if (w.agents[id]?.alive) feel(w.agents[id], `se perdió «${o.titulo}»`, -4, w.tick + 2 * 144); }
    w.emit("arte", text, {});
  }
}
export const tituloDe = (o, x) => `«${o.titulo}», ${o.forma} de ${o.autor} (${QUALITY[o.calidad]})`;
// Lo que lee el que manda, en una línea.
export function arteView(w, f) {
  const n = Object.values(w.arte || {}).filter(o => o.casa === f.key).length, c = mejorCancion(f), h = hechoDe(w, f);
  return `${n} obras${c ? `; canción: «${c.titulo}»` : ""}; ${h ? `sin contar: ${h.titulo}` : "nada nuevo que contar"}`;
}
// Lo que ve la web de cada obra.
export const artePublico = w => Object.entries(w.arte || {}).map(([k, o]) => { const [x, y] = k.split(",").map(Number); return { x, y, form: o.forma, title: o.titulo, by: o.autor, q: QUALITY[o.calidad], fact: `${o.clock}: ${o.hecho}`, fortress: w.fortresses[o.casa]?.name }; });
