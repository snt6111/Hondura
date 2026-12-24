// Sociedad: cómo se llevan entre ellos, y qué hacen juntos. Reglas del mundo, sin llamadas al modelo.
//
// - Trato: cada par de habitantes tiene un número (a.trato[id]) que sube con lo que hacen el uno por el otro (TRATO_POR) y
//   pasa por GRADOS. Un amigo que muere duele más; una pareja con una cama libre en casa puede tener un hijo.
// - Charla: con alguien de su casa cerca y sin haber charlado hace rato, el mundo se la ofrece como cualquier otra necesidad
//   (needs_near.compania): la usan todos, sin saber de charlas. Hablan de algo que pasó de verdad (TEMAS).
// - Fiesta: la casa festeja en su sala lo que logró. Cuesta comida y horas de trabajo.
// - Entierro: la casa marca una tumba donde cayó cada uno de los suyos.
// - Ideal: lo que más valora el pueblo. Cada uno da algo y cuesta algo (IDEALES).
// - Lealtad: con el ánimo por el piso y sin trato con su rey, un seguidor deja de cumplir órdenes y hace lo suyo.
import { feel, MOOD_START } from "./mood.js";
import { reservada } from "./cuartos.js";
import { cantar } from "./arte.js";

export const TRATO_MAX = 20;
export const TRATO_POR = { charla: 3, fiesta: 1, regalo: 1, cura: 3, ensena: 2 };
export const GRADOS = [ // de mayor a menor
  { key: "pareja", min: 14, use: "con una cama libre y comida guardada, el que llega a la casa puede nacer como su hijo" },
  { key: "amigo", min: 7, use: "charlar con un amigo levanta más el ánimo; si muere, duele más" },
  { key: "conocido", min: 2, use: "ya tienen trato" },
];
export const CHARLA_CADA = 72, CHARLA_TICKS = 4, CHARLA_LEJOS = 12;
export const FIESTA_CADA = 3 * 144, FIESTA_TICKS = 18, FIESTA_ANIMO = 12;
export const HIJO_CADA = 5 * 144;
export const LUGAR_HIJOS = 2; // cuántos hijos entran en una casa completa: sin esto la casa se llenaba de forasteros antes de que hubiera parejas
export const IDEAL_CADA = 5 * 144;
export const DESCONTENTO = 30, LEAL = 75;

// da: { trabajo, llegada, xp, duelo, honor_tumba, comida_fiesta, animo }. use: lo que gana y lo que pierde el pueblo.
export const IDEALES = {
  trabajo: { use: "trabajan un 10 % más rápido, con un poco menos de ánimo", da: { trabajo: 1.1, animo: -4 } },
  hospitalidad: { use: "recibir gente cuesta la mitad de comida; las fiestas, el doble", da: { llegada: 0.5, comida_fiesta: 2 } },
  saber: { use: "aprenden un 25 % más rápido y trabajan un 5 % más lento", da: { xp: 1.25, trabajo: 0.95 } },
  memoria: { use: "las muertes duelen la mitad y cada entierro da prestigio; dejar a alguien sin enterrar pesa el doble", da: { duelo: 0.5, honor_tumba: 10, sin_enterrar: 2 } },
};
export const idealDa = (f, key, def = 1) => IDEALES[f?.ideal?.kind]?.da[key] ?? def;
// El ideal propio de cada uno: sale de su nombre, así es siempre el mismo.
export const idealDe = a => { let h = 7; for (const c of a.name) h = (h * 31 + c.charCodeAt(0)) >>> 0; return Object.keys(IDEALES)[h % Object.keys(IDEALES).length]; };

const vivos = (w, f) => f.members.map(id => w.agents[id]).filter(a => a?.alive);
export const trato = (a, b) => a.trato?.[b.id] || 0;
export const grado = n => GRADOS.find(g => n >= g.min)?.key || null;

// Suma trato entre dos. Si pasan a ser amigos o pareja, queda en la crónica de los dos y de su casa.
export function acercar(w, a, b, por) {
  if (!a || !b || a === b) return;
  const antes = trato(a, b), n = Math.min(TRATO_MAX, antes + (TRATO_POR[por] || 0));
  (a.trato ||= {})[b.id] = n; (b.trato ||= {})[a.id] = n;
  const g = grado(n);
  if (g === grado(antes) || g === "conocido") return;
  if (g === "pareja") {
    if (a.pareja || b.pareja) { a.trato[b.id] = b.trato[a.id] = GRADOS[0].min - 1; return; } // ya tiene: siguen siendo amigos
    a.pareja = b.id; b.pareja = a.id;
  }
  const text = g === "pareja" ? `${a.name} y ${b.name} son pareja.` : `${a.name} y ${b.name} se hicieron amigos.`;
  for (const p of [a, b]) { w.chronicle(p, text); feel(p, g === "pareja" ? "encontró pareja" : "tiene un amigo nuevo", 8, w.tick + 3 * 144); }
  const f = w.fortressOf(a);
  if (f && f === w.fortressOf(b)) w.fortressLog(f, text);
  w.emit("vinculo", text, { agent: a.id });
}

// ---------- charlas ----------
// De qué hablan: el primero que se cumple. t(w, a, b, f) devuelve la frase con algo que pasó de verdad, o null.
const ultimo = (f, re) => f?.chronicle.slice(-8).reverse().find(e => !e.by && re.test(e.text))?.text;
export const TEMAS = [
  (w, a, b) => { const d = Object.values(w.agents).find(o => !o.alive && w.tick - (o.diedAt || 0) < 3 * 144 && (trato(a, o) >= 2 || trato(b, o) >= 2)); return d && `recordaron a ${d.name}`; },
  (w, a, b) => (a.wounds?.length || b.wounds?.length) ? `hablaron de la herida de ${a.wounds?.length ? a.name : b.name}` : null,
  (w, a, b, f) => { const t = ultimo(f, /^Obra terminada: /); return t && `se felicitaron por ${t.replace(/^Obra terminada: /, "la obra: ").replace(/\.$/, "")}`; },
  (w, a, b, f) => { const t = ultimo(f, / ya es | llegó a vivir/); return t && `comentaron que ${t.replace(/\.$/, "")}`; },
  (w, a, b) => Math.min(a.mood ?? MOOD_START, b.mood ?? MOOD_START) < 40 ? "se quejaron de cómo están las cosas" : null,
  (w, a, b, f) => f?.ideal && idealDe(a) === f.ideal.kind ? `hablaron de lo que vale para los suyos: ${f.ideal.kind}` : null,
  (w, a, b) => (a.trato?.[b.id] || 0) >= 7 ? "se rieron de cosas de antes" : "se contaron de dónde vienen",
];
export const temaDe = (w, a, b) => { const f = w.fortressOf(a); for (const t of TEMAS) { const s = t(w, a, b, f); if (s) return s; } };
const ocupado = o => o.task?.type === "sleep" || o.task?.type === "attack" || o.task?.type === "charlar" || o.crisis;
export const puedeCharlar = (w, a, b) => b?.alive && b !== a && !ocupado(b) && !((b.charla || -1e9) + CHARLA_CADA > w.tick);
// Con quién podría charlar ahora: alguien de su casa, en su piso y cerca; primero, con quien ya tiene trato.
export function companiaDe(w, a) {
  const f = w.fortressOf(a);
  if (!f || (a.charla ?? -1e9) + CHARLA_CADA > w.tick || a.hunger >= 60 || a.energy <= 20) return null;
  const d = b => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const b = vivos(w, f).filter(b => puedeCharlar(w, a, b) && d(b) <= CHARLA_LEJOS).sort((p, q) => d(p) - trato(a, p) - d(q) + trato(a, q))[0];
  return b ? { type: b.name, x: b.x, y: b.y, dist: d(b), use: [{ action: "charlar", args: { with: b.name } }] } : null;
}
export function charlaTerminada(w, a, b) {
  const tema = temaDe(w, a, b), amigos = trato(a, b) >= 7;
  for (const [p, q] of [[a, b], [b, a]]) { p.charla = w.tick; feel(p, `charló con ${q.name}`, amigos ? 6 : 4, w.tick + 144); }
  a.dijo = { t: tema, con: b.name, tick: w.tick };
  acercar(w, a, b, "charla");
  w.emit("charla", `${a.name} y ${b.name} ${tema}.`, { agent: a.id });
  return tema;
}

// ---------- fiestas ----------
export const comidaFiesta = (w, f) => Math.ceil(vivos(w, f).length * idealDa(f, "comida_fiesta"));
const salaDe = (w, f) => w.roomsOf(f).find(r => r.items.table);
// Por qué no se puede festejar ahora, o null.
export function faltaFiesta(w, f) {
  if (f.fiesta) return "ya hay una fiesta";
  if (!salaDe(w, f)) return "falta una sala cerrada con mesa (plano sala)";
  const espera = (f.ultimaFiesta ?? -1e9) + FIESTA_CADA - w.tick;
  if (espera > 0) return `hubo una hace poco: esperá ${Math.ceil(espera / 144)} días`;
  const hay = w.storedFood(f), pide = comidaFiesta(w, f) + 4;
  if (hay < pide) return `hacen falta ${pide} de comida en los cofres y hay ${hay}`;
  const s = salaDe(w, f).cells[0];
  if (w.hostileNear(f, 10) || w.hostileNear({ x: s[0], y: s[1] }, 10)) return "hay una criatura brava cerca de la casa";
  return null;
}
export function empezarFiesta(w, f, por) {
  const c = salaDe(w, f).cells.filter(([x, y]) => w.passable(x, y)), [x, y] = c[Math.floor(c.length / 2)];
  f.fiesta = { x, y, por, until: w.tick + FIESTA_TICKS }; f.ultimaFiesta = w.tick; f.motivo = null;
  w.tellFortress(f, `Hay fiesta en la sala de ${f.name} en (${x},${y}): ${por}.`);
  w.emit("fiesta", `${f.name} hace una fiesta en su sala: ${por}.`, { fortress: f.key });
}
const enFiesta = (f, a) => Math.max(Math.abs(a.x - f.fiesta.x), Math.abs(a.y - f.fiesta.y)) <= 3;
export function fiestaPara(w, a) {
  const f = w.fortressOf(a);
  if (!f?.fiesta || a.hunger >= 80 || a.energy <= 15) return null;
  const { x, y } = f.fiesta, dist = w.colDist(a, f.fiesta), ya = enFiesta(f, a);
  return dist > 40 ? null : { type: "fiesta", x, y, dist: ya ? 0 : Math.max(1, dist), use: ya ? [] : [{ action: "move_to", args: { x, y } }] };
}
function terminarFiesta(w, f) {
  const van = vivos(w, f).filter(a => enFiesta(f, a)), por = f.fiesta.por;
  if (van.length) {
    w.takeStoredFood(f, Math.ceil(van.length * idealDa(f, "comida_fiesta")));
    for (const a of van) { a.hunger = Math.max(0, a.hunger - 25); feel(a, `fiesta: ${por}`, FIESTA_ANIMO, w.tick + 3 * 144); }
    van.forEach((a, i) => { for (const b of van.slice(i + 1)) acercar(w, a, b, "fiesta"); });
    const canto = cantar(w, f, van); // la mejor canción de la casa, si hay (src/arte.js)
    w.fortressLog(f, `Fiesta en la sala (${por}): fueron ${van.map(a => a.name).join(", ")}.${canto}`);
  }
  w.emit("fiesta", van.length ? `Terminó la fiesta de ${f.name}: fueron ${van.length}.` : `A la fiesta de ${f.name} no fue nadie.`, { fortress: f.key });
  f.fiesta = null;
}

// ---------- entierros ----------
// Los suyos que cayeron y siguen sin tumba, adonde se puede llegar.
export const sinEnterrar = (w, f) => Object.values(w.agents).filter(d => !d.alive && !d.buried && d.diedIn === f.key);
function marcarTumba(w, f) {
  if ((f.planos || []).some(p => p.kind === "tumba")) return;
  const d = sinEnterrar(w, f).find(d => w.tick - (d.diedAt || 0) >= 24 && w.colDist(d, f) <= 40 && !w.hostileNear(d, 10) && !(d.sinTumba > w.tick));
  if (!d) return;
  const l = w.nearest(d, (x, y) => w.passable(x, y) && !w.structureAt(x, y) && !["bush", "puddle", "marsh"].includes(w.tile(x, y)) && !reservada(f, x, y, "tomb"), false, 6);
  if (!l) { d.sinTumba = w.tick + 144; return; }
  (f.planos ||= []).unshift({ kind: "tumba", x: l.x, y: l.y, r: 0, doors: [], de: d.id, tick: w.tick, celdas: [[l.x, l.y, "tomb"]] });
  w.fortressLog(f, `Van a enterrar a ${d.name} donde cayó.`);
}

// ---------- el paso de la sociedad ----------
// Cada 6 ticks, por fortaleza.
export function sociedadStep(w, f) {
  const gente = vivos(w, f);
  if (!gente.length) return;
  f.planos = (f.planos || []).filter(p => p.kind !== "tumba" || (!w.agents[p.de]?.buried && w.tick - p.tick < 5 * 144)); // hecha o imposible: se saca
  marcarTumba(w, f);
  if (f.fiesta && w.tick >= f.fiesta.until) terminarFiesta(w, f);
  else if (f.motivo && !w.isNight && !faltaFiesta(w, f)) empezarFiesta(w, f, f.motivo);
  // el pueblo que ya es villa y no tiene ideal toma el de la mayoría; el rey lo puede cambiar
  if (!f.ideal && f.etapa) {
    const n = {}; for (const a of gente) n[idealDe(a)] = (n[idealDe(a)] || 0) + 1;
    ponerIdeal(w, f, Object.entries(n).sort((a, b) => b[1] - a[1])[0][0], "es lo que más valora su gente");
  }
}
export function ponerIdeal(w, f, kind, por) {
  const antes = f.ideal?.kind;
  f.ideal = { kind, tick: w.tick };
  for (const a of vivos(w, f)) if (antes && idealDe(a) === antes) feel(a, `su pueblo dejó de valorar: ${antes}`, -8, w.tick + 3 * 144);
  w.fortressLog(f, `El ideal del pueblo es ${kind} (${por}).`);
  w.emit("ideal", `${f.name} pone por delante un ideal: ${kind}.`, { fortress: f.key });
}
// Una vez por día: el ideal compartido y el costo del ideal.
export function sociedadDay(w, f, hasta) {
  if (!f.ideal) return;
  const d = idealDa(f, "animo", 0);
  for (const a of vivos(w, f)) {
    if (idealDe(a) === f.ideal.kind) feel(a, `su pueblo valora lo mismo: ${f.ideal.kind}`, 5, hasta);
    if (d) feel(a, `el ideal de ${f.ideal.kind} exige`, d, hasta);
  }
}
// Quiénes pueden tener un hijo ahora: una pareja de la casa, los dos vivos, sin hijos recientes.
export const padresPosibles = (w, f) => vivos(w, f).filter(a => a.pareja && a.id < a.pareja).map(a => [a, w.agents[a.pareja]])
  .find(([a, b]) => b?.alive && b.fortress === f.key && [a, b].every(p => w.tick - (p.lastChild ?? -1e9) >= HIJO_CADA)) || null;

// ---------- lealtad ----------
export function lealtad(w, a) {
  const f = w.fortressOf(a), rey = f && vivos(w, f).find(o => f.roles[o.id] === "cabecilla");
  if (!rey || rey === a) return null;
  const n = (a.mood ?? MOOD_START) + trato(a, rey) * 1.5 + (f.ideal && idealDe(a) === f.ideal.kind ? 5 : 0);
  return n < DESCONTENTO ? "descontento" : n >= LEAL ? "leal" : "conforme";
}
// Lo que lee cada uno de los suyos: "Kelda (pareja), Nyr (amigo)".
export const lazosDe = (w, a, max = 3) => Object.entries(a.trato || {}).map(([id, n]) => [w.agents[id], n]).filter(([o, n]) => o?.alive && n >= 7)
  .sort((p, q) => q[1] - p[1]).slice(0, max).map(([o, n]) => `${o.name} (${a.pareja === o.id ? "pareja" : "amigo"})`).join(", ");
// Lo que lee el que manda, en una línea.
export function sociedadView(w, f) {
  const g = vivos(w, f), mal = g.filter(a => lealtad(w, a) === "descontento").map(a => a.name), sin = sinEnterrar(w, f).map(d => d.name);
  const animo = Math.round(g.reduce((n, a) => n + (a.mood ?? MOOD_START), 0) / (g.length || 1)), falta = faltaFiesta(w, f);
  return `ánimo medio ${animo}; ideal: ${f.ideal?.kind || "ninguno"}; fiesta: ${falta ? `no, ${falta}` : "se puede"}${mal.length ? `; descontentos, no cumplen órdenes: ${mal.join(", ")}` : ""}${sin.length ? `; sin enterrar: ${sin.slice(0, 4).join(", ")}` : ""}`;
}
