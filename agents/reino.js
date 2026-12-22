// Reinos: cada enano de Claude es el rey de un pueblo. El rey decide con el modelo; su pueblo (los seguidores)
// trabaja por reglas, con su propio capataz y su piloto automático, sin llamar al modelo.
//
//   - El rey da órdenes con la herramienta "ordenes": a cada seguidor le pone un papel (guardia, recolector, minero,
//     artesano), el orden de sus prioridades y una meta. La orden le llega en el acto: los seguidores corren en el
//     mismo programa que el rey. No pueden desobedecer (no deciden), pero pueden no lograrlo: les falta material,
//     no hay camino o se mueren. El piloto va primero: si hay peligro, huyen; si tienen hambre o sueño, comen o duermen.
//   - El rey nombra un heredero (herramienta "heredero"). Si el rey muere con un heredero vivo, el heredero se corona
//     y hereda sus lecciones con sus votos y las costumbres del pueblo. Si muere sin heredero vivo, la estirpe termina:
//     el pueblo se dispersa y, después de una pausa, nace otra estirpe con un rey nuevo.
//   - Costumbres del pueblo: una lección del rey confirmada muchas veces (COSTUMBRE_VOTOS votos o más) se puede volver
//     una regla fija que los seguidores cumplen solos (herramienta "costumbre"). Si la experiencia la desmiente (la
//     lección baja de COSTUMBRE_PIERDE votos o se borra), la costumbre se pierde.
//
// Todo lo de este archivo son funciones de lo que percibe cada enano (o) y del estado del reino: se prueba sin red.
import { newCapatazState, setPriorities, setMeta, metaProgress, DEFAULT_PRIO } from "./capataz.js";
import { newPilotState, armed } from "./piloto.js";
import { lej, pisoDe } from "./pisos.js";

export const SEGUIDORES = 3;         // seguidores con los que arranca cada reino
export const MAX_PUEBLO = 11;        // tope de seguidores vivos de un reino (con el rey, los 12 miembros de la última etapa; el mundo limita según la etapa)
export const PAUSA_DIAS = 1;         // después de que cae una estirpe, cuántos días de juego tarda en volver (antes, 24 horas reales)
export const COSTUMBRE_VOTOS = 6;    // votos que necesita una lección para volverse costumbre
export const COSTUMBRE_PIERDE = 4;   // con menos votos, la costumbre se pierde
export const MAX_COSTUMBRES = 4;
export const SIN_CAMINO_TICKS = 36;
// Los seguidores trabajan cerca de casa: a más de CERCA_RADIO casillas, sin hacer nada, vuelven. Antes se alejaban buscando
// recursos y morían lejos (Kelda, la heredera de Tolmo, a unas 100 casillas). Solo se alejan si el rey les pone "explorar".
export const CERCA_RADIO = 15; // sin camino hacia el rey o la casa, un seguidor deja de insistir 6 horas de juego
const ROMAN = ["", "", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"];
export const roman = n => ROMAN[n] ?? String(n);

// Rasgo de cada seguidor: cambia sus reglas (no hay modelo que lea una personalidad).
export const RASGOS = {
  valiente: { desc: "valiente: tarda en huir", pilot: { fleeHealth: 30, fleeDanger: 18 } },
  prudente: { desc: "prudente: huye antes y no se aleja de noche", pilot: { fleeHealth: 65, fleeDanger: 8 }, noche: true },
  trabajador: { desc: "trabajador: junta más antes de ir al cofre", capataz: { haulAt: 18 } },
};

// Papeles que el rey reparte. prio: prioridades del capataz con las que arranca cada papel.
export const PAPELES = {
  guardia: { desc: "cuida al rey y al heredero: se queda cerca y pelea con lo que se les acerque", vocation: "cazador", prio: ["comida", "guardar"] },
  recolector: { desc: "junta comida y la lleva al cofre del reino", vocation: "recolector", prio: ["comida", "juntar:berries", "guardar"] },
  minero: { desc: "saca piedra y mineral para el reino", vocation: "excavador", prio: ["comida", "juntar:stone", "guardar", "oficio"] },
  artesano: { desc: "trabaja de su oficio y construye lo que le falta a la casa", vocation: "constructor", prio: ["comida", "encargo", "guardar", "oficio"] },
};
const PAPEL_INICIAL = ["guardia", "recolector", "minero", "artesano"];

// Costumbres: las reglas fijas que los seguidores saben cumplir. El rey elige cuál, a partir de una lección suya.
export const COSTUMBRES = {
  refugio: { desc: "con peligro cerca, todos al refugio (menos los guardias)", pilot: { fleeHealth: 101 } },
  reserva: { desc: "cada uno lleva comida de reserva para varios días", capataz: { foodReserve: 6 } },
  noche: { desc: "de noche, todos adentro del territorio", noche: true },
  cerca: { desc: "todos trabajan pegados a casa (a 8 casillas, no a 15)", cerca: true, radio: 8 },
};

const NOMBRES = ["Durni", "Kelda", "Borin", "Hilda", "Thrain", "Sigra", "Orvo", "Mabli", "Grunda", "Fili", "Ragna", "Tobbe", "Ylva",
  "Hakon", "Brimi", "Askel", "Dagny", "Eirik", "Frida", "Gorm", "Inge", "Joral", "Kolbe", "Liv", "Magni", "Norna", "Osvi", "Runa",
  "Snorri", "Tyra", "Ulfa", "Varik", "Brenna", "Dvalin", "Edda", "Harald", "Idun", "Kari", "Lofn", "Nyr", "Orm", "Saga", "Teit"];
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const clean = (t, n = 120) => String(t || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

// ---------- estado del reino ----------
// Se guarda en STATE/<rey>.reino.json. lin: el archivo de linaje de versiones anteriores (gen, name), para migrar.
export function nuevoReino(base, lin = null) {
  return {
    base: base.name, gen: lin?.gen || 1, estirpe: 1,
    rey: { name: lin?.name || base.name, about: base.about, vocation: base.vocation, n: 1 },
    legado: lin?.legacy || null, // lecciones del rey anterior (con sus votos), para el próximo rey de la estirpe
    reyes: [], heredero: null, seguidores: [], costumbres: [], caida: null, muertes: [],
  };
}

// Un seguidor nuevo, con nombre libre, rasgo y papel (los primeros cubren los papeles en orden).
export function seguidorNuevo(reino, tomados = new Set(), rnd = Math.random) {
  const usados = new Set([...tomados, ...reino.seguidores.map(s => s.name), reino.rey?.name].filter(Boolean).map(n => n.toLowerCase()));
  const libres = NOMBRES.filter(n => !usados.has(n.toLowerCase()));
  const name = libres.length ? libres[Math.floor(rnd() * libres.length)] : `${NOMBRES[Math.floor(rnd() * NOMBRES.length)]} ${reino.seguidores.length + 2}`;
  const vivos = reino.seguidores.filter(s => s.alive !== false);
  const papel = PAPEL_INICIAL.find(p => !vivos.some(s => s.papel === p)) || "artesano";
  const rasgos = Object.keys(RASGOS);
  const rasgo = rasgos[Math.floor(rnd() * rasgos.length)];
  const cs = newCapatazState();
  cs.prio = PAPELES[papel].prio.slice();
  return { name, rasgo, papel, vocation: PAPELES[papel].vocation, about: `${RASGOS[rasgo].desc.split(":")[0]}, del pueblo de ${reino.base}`, alive: true, cs, ps: newPilotState() };
}

export const seguidor = (reino, name) => reino.seguidores.find(s => s.alive !== false && s.name.toLowerCase() === String(name || "").trim().toLowerCase());

export const LUGAR_MAX = 30; // hasta dónde de la casa se puede mandar a alguien: más lejos, muere solo
const cuantos = reino => [...new Set(reino.seguidores.filter(s => s.alive !== false).map(s => s.papel))];

// ---------- herramientas del rey ----------
export const TOOLS = [
  {
    name: "ordenes",
    description: `Dar una orden a un seguidor, a todos o a un papel entero: su papel (${Object.entries(PAPELES).map(([k, p]) => `${k}: ${p.desc}`).join("; ")}), el orden de sus prioridades, una meta y dónde. Le llega en el acto y la trabaja solo; en "Tu pueblo" ves cuánto avanzó o por qué no pudo. No gasta tu turno.`,
    input_schema: {
      type: "object", additionalProperties: false, required: ["seguidor"],
      properties: {
        seguidor: { type: "string", description: "su nombre, todos, o un papel (a todos los que lo tienen)" },
        papel: { type: "string", enum: Object.keys(PAPELES) },
        prioridades: { type: "array", maxItems: 6, items: { type: "string" }, description: "como en tu herramienta prioridades, por ejemplo [\"comida\", \"juntar:wood\", \"guardar\"]" },
        meta: { type: "object", additionalProperties: false, properties: { texto: { type: "string" }, hacer: { type: "string", description: "construir:<estructura>, fabricar:<objeto>, juntar:<recurso> o ninguna" }, cantidad: { type: "integer" } } },
        lugar: { type: "object", additionalProperties: false, required: ["x", "y"], properties: { x: { type: "integer" }, y: { type: "integer" } }, description: "casilla donde juntar (usá my_fortress.territory) o el puesto de un guardia. Con papel y sin lugar, vuelve a lo normal" },
      },
    },
  },
  {
    name: "heredero",
    description: "Nombrar a un seguidor como tu heredero: si morís, se corona él, con tus lecciones y las costumbres del pueblo. Se queda cerca de casa y huye antes. Si sos cabecilla, también le das el cargo de heredero en la fortaleza. No gasta tu turno.",
    input_schema: { type: "object", additionalProperties: false, required: ["seguidor"], properties: { seguidor: { type: "string", description: "nombre del seguidor" } } },
  },
  {
    name: "costumbre",
    description: `Volver costumbre del pueblo una de tus lecciones confirmadas (con ${COSTUMBRE_VOTOS} votos o más), eligiendo la regla que mejor la cumple: ${Object.entries(COSTUMBRES).map(([k, c]) => `${k} (${c.desc})`).join("; ")}. Tus seguidores la siguen solos y tu heredero la hereda. Con dejar: true la quitás. Si la lección pierde votos, la costumbre se pierde. No gasta tu turno.`,
    input_schema: {
      type: "object", additionalProperties: false, required: ["regla"],
      properties: { regla: { type: "string", enum: Object.keys(COSTUMBRES) }, leccion: { type: "integer", description: "número de la lección (como en tu lista de lecciones)" }, dejar: { type: "boolean" } },
    },
  },
];

// Aplica una orden del rey. K: lo que prepara el capataz. Devuelve el mensaje que ve el rey (dice la causa si no se pudo).
// casa: dónde vive el pueblo ({ x, y }), para no mandar a nadie demasiado lejos.
export function ordenar(reino, input = {}, K, casa = null) {
  const a = String(input.seguidor || "").trim().toLowerCase();
  if (a === "todos" || PAPELES[a]) {
    const varios = reino.seguidores.filter(s => s.alive !== false && !s.disperso && (a === "todos" || s.papel === a));
    if (!varios.length) return `No tenés ningún ${a === "todos" ? "seguidor" : a} vivo. Papeles que hay: ${cuantos(reino).join(", ") || "ninguno"}.`;
    return varios.map(s => ordenar(reino, { ...input, seguidor: s.name }, K, casa)).join(" ");
  }
  const s = seguidor(reino, input.seguidor);
  if (!s) return `No tenés un seguidor vivo llamado ${clean(input.seguidor, 30) || "así"}. Tu pueblo: ${vivosTexto(reino)}.`;
  const partes = [], l = input.lugar && { x: Math.round(Number(input.lugar.x)), y: Math.round(Number(input.lugar.y)) };
  if (l) {
    if (!Number.isFinite(l.x) || !Number.isFinite(l.y)) return `Para mandar a ${s.name} a un lugar poné x e y.`;
    if (s.name === reino.heredero) return `${s.name} es tu heredero y no se aleja de casa: mandá a otro.`;
    if (casa && lej(l, casa) > LUGAR_MAX) return `(${l.x},${l.y}) queda a ${lej(l, casa)} casillas de tu casa y lo más lejos que se puede mandar es a ${LUGAR_MAX}: elegí algo más cerca.`;
  }
  if (input.papel) {
    if (!PAPELES[input.papel]) return `Papel desconocido. Opciones: ${Object.keys(PAPELES).join(", ")}.`;
    if (input.papel === "guardia" && s.papel !== "guardia" && reino.seguidores.filter(x => x.alive !== false && x.papel === "guardia").length >= 3) return "Ya tenés 3 guardias: primero cambiale el papel a uno.";
    s.papel = input.papel; s.lugar = null;
    if (!input.prioridades) s.cs.prio = PAPELES[s.papel].prio.slice();
    partes.push(`ahora es ${s.papel}`);
  }
  if (input.prioridades) partes.push(`prioridades: ${setPriorities(s.cs, input.prioridades).join(", ")}`);
  if (input.meta?.hacer) partes.push(setMeta(K, s.cs, input.meta).replace(/^Tu meta/, "meta").replace(/Tu capataz la va a trabajar solo\./, "").trim());
  if (l) { s.lugar = l; partes.push(s.papel === "guardia" ? `su puesto es (${l.x},${l.y})` : `junta en (${l.x},${l.y})`); }
  if (!partes.length) return `Para darle una orden a ${s.name}, poné papel, prioridades, meta o lugar.`;
  s.mandado = !!(input.prioridades || (s.mandado && !input.papel));
  return `${s.name}: ${partes.join("; ")}.`;
}

export function nombrarHeredero(reino, name) {
  const s = seguidor(reino, name);
  if (!s) return { ok: false, message: `No tenés un seguidor vivo llamado ${clean(name, 30) || "así"}. Tu pueblo: ${vivosTexto(reino)}.` };
  reino.heredero = s.name; s.lugar = null;
  if (s.papel === "guardia") { s.papel = "artesano"; s.cs.prio = PAPELES.artesano.prio.slice(); } // el heredero no sale a pelear
  return { ok: true, message: `${s.name} es tu heredero: se queda cerca de casa y, si morís, se corona.` };
}

// Volver costumbre una lección (o dejarla). lessons y votesOf: los de la memoria del rey.
export function costumbre(reino, input = {}, lessons = [], votesOf = () => 0) {
  const c = COSTUMBRES[input.regla];
  if (!c) return `Costumbre desconocida. Opciones: ${Object.keys(COSTUMBRES).join(", ")}.`;
  if (input.dejar) {
    const antes = reino.costumbres.length;
    reino.costumbres = reino.costumbres.filter(x => x.regla !== input.regla);
    return antes === reino.costumbres.length ? `Tu pueblo no tenía la costumbre ${input.regla}.` : `Tu pueblo dejó la costumbre ${input.regla}.`;
  }
  const l = lessons[Number(input.leccion) - 1];
  if (!l) return `No tenés una lección número ${input.leccion ?? "?"}: elegí una de tu lista de lecciones.`;
  const v = votesOf(l);
  if (v < COSTUMBRE_VOTOS) return `La lección ${input.leccion} tiene ${v} votos: hacen falta ${COSTUMBRE_VOTOS} para volverla costumbre. Confirmala en tus próximas reflexiones.`;
  if (!reino.costumbres.some(x => x.regla === input.regla) && reino.costumbres.length >= MAX_COSTUMBRES) return `Tu pueblo ya tiene ${MAX_COSTUMBRES} costumbres: dejá una primero.`;
  reino.costumbres = [...reino.costumbres.filter(x => x.regla !== input.regla), { regla: input.regla, leccion: l }];
  return `Tu pueblo tiene una costumbre nueva: ${c.desc} (por tu lección "${l}").`;
}

// Las costumbres cuya lección se borró o perdió votos se pierden. Devuelve los avisos para el diario del rey.
export function revisarCostumbres(reino, lessons = [], votesOf = () => 0) {
  const avisos = [];
  reino.costumbres = reino.costumbres.filter(x => {
    const sigue = lessons.includes(x.leccion) && votesOf(x.leccion) >= COSTUMBRE_PIERDE;
    if (!sigue) avisos.push(`Mi pueblo dejó la costumbre "${COSTUMBRES[x.regla]?.desc || x.regla}": la experiencia desmintió la lección que la sostenía.`);
    return sigue;
  });
  return avisos;
}

// ---------- lo que lee el rey ----------
const vivosTexto = reino => reino.seguidores.filter(s => s.alive !== false).map(s => s.name).join(", ") || "nadie";

// Unas líneas cortas para el mensaje de cada turno del rey. estado: lo último que se vio de cada seguidor.
export function lineasRey(reino, estado = {}) {
  const n = reino.rey?.n || 1;
  const vivos = reino.seguidores.filter(s => s.alive !== false);
  const her = reino.heredero && seguidor(reino, reino.heredero);
  const eh = her && estado[her.name];
  const lineas = [`Tu reino: sos ${n === 1 ? "el primer rey" : `el rey número ${n}`} de la estirpe de ${reino.base}.`];
  lineas.push(her ? `- Heredero: ${her.name}${eh ? ` (salud ${eh.health}${eh.lejos ? ", lejos de casa" : ""})` : ""}.` : "- ¡No tenés heredero! Si morís ahora, tu estirpe termina y tu pueblo se dispersa: nombrá uno con la herramienta heredero.");
  lineas.push(`- Tu pueblo: ${vivos.length ? vivos.map(s => {
    const e = estado[s.name], m = s.cs?.meta;
    // lo que le mandaste y cómo va: sin esto el rey no sabía si sus órdenes se cumplían
    const orden = [m && `meta ${m.texto} ${e?.meta ?? m.hechos}/${m.n}`, s.mandado && s.cs?.prio?.length && `prioridades ${s.cs.prio.join(">")}`, s.lugar && `en (${s.lugar.x},${s.lugar.y})`].filter(Boolean).join(", ");
    const no = e?.trabado || s.cs?.falla?.why;
    return `${s.name} (${s.papel}, ${s.rasgo}${s.name === reino.heredero ? ", heredero" : ""}): ${e ? `${e.doing || "sin hacer nada"}, salud ${e.health}` : "llegando"}${orden ? `; orden: ${orden}${e?.rebelde ? " (descontento: no la cumple)" : ""}` : ""}${no ? `; no pudo: ${no}` : ""}`;
  }).join(" | ") : "nadie"}.`);
  lineas.push(`- Costumbres: ${reino.costumbres.length ? reino.costumbres.map(x => x.regla).join(", ") : `ninguna (una lección con ${COSTUMBRE_VOTOS} votos o más se puede volver costumbre)`}.`);
  return lineas.join("\n") + "\n";
}

// ---------- reglas de cada seguidor ----------
// Configuración del piloto y del capataz de un seguidor: su rasgo, su papel, las costumbres y si es el heredero.
export function cfgSeguidor(reino, s, PILOT, CAPATAZ) {
  const pilot = { ...PILOT, ...(RASGOS[s.rasgo]?.pilot || {}) };
  const capataz = { ...CAPATAZ, ...(RASGOS[s.rasgo]?.capataz || {}) };
  // cerca de casa por defecto; el rey lo suelta poniéndole "explorar" en las prioridades
  let noche = !!RASGOS[s.rasgo]?.noche, cerca = !(s.cs?.prio || []).includes("explorar"), radio = CERCA_RADIO;
  for (const x of reino.costumbres) {
    const c = COSTUMBRES[x.regla];
    if (!c) continue;
    if (c.pilot && s.papel !== "guardia") Object.assign(pilot, c.pilot);
    if (c.capataz) Object.assign(capataz, c.capataz);
    noche ||= !!c.noche;
    if (c.cerca) { cerca = true; radio = Math.min(radio, c.radio || radio); }
  }
  const heredero = s.name === reino.heredero;
  if (heredero) { pilot.fleeHealth = Math.max(pilot.fleeHealth, 70); pilot.fleeDanger = Math.min(pilot.fleeDanger, 6); cerca = true; noche = true; radio = 8; }
  if (s.papel === "guardia") cerca = true;
  return { pilot, capataz, noche, cerca, radio, heredero };
}

// Un seguidor descontento (you.loyalty, lo calcula el mundo) no cumple lo que mandó el rey: trabaja según su papel, donde
// quiera y sin la meta. No se borra nada: cuando se le pasa, retoma las órdenes. fn: lo que decide mientras tanto.
export function conOrdenes(s, cumple, fn) {
  if (cumple) return fn();
  const { lugar } = s, { prio, meta } = s.cs;
  s.lugar = null; s.cs.prio = PAPELES[s.papel].prio.slice(); s.cs.meta = null;
  try { return fn(); } finally { s.lugar = lugar; s.cs.prio = prio; s.cs.meta = meta; }
}

// La casa del seguidor: la fortaleza del rey, si el rey es su cabecilla; si no, donde está el rey.
export function casaDe(rey) {
  if (!rey) return null;
  if (rey.fortaleza?.cabecilla) return { x: rey.fortaleza.x, y: rey.fortaleza.y, name: rey.fortaleza.name, fortaleza: true };
  return { x: rey.x, y: rey.y, fortaleza: false };
}

// Un paso hacia (x, y) (a otro piso, move_to va solo por la escalera): si está lejos, hasta 30 casillas en esa dirección (move_to busca camino hasta un límite).
export function pasoHacia(from, to, max = 30) {
  const dx = to.x - from.x, dy = to.y - from.y, d = Math.max(Math.abs(dx), Math.abs(dy));
  if (d <= max || (pisoDe(from) !== pisoDe(to) && lej(from, to) <= max)) return { x: to.x, y: to.y };
  return { x: Math.round(from.x + dx * max / d), y: Math.round(from.y + dy * max / d) };
}

const realFood = (inv = {}, food = {}) => Object.keys(food).filter(k => food[k] >= 15).reduce((n, k) => n + (inv[k] || 0), 0);
const amenaza = c => !c.asleep && c.tame === undefined && c.temper !== "dócil"; // los animales de rebaño (tame) no son un peligro

// Lo que un seguidor hace por su papel y las costumbres antes de pedirle trabajo al capataz. rey: lo último que se vio
// del rey ({ x, y, fortaleza }); heredero: posición del heredero. Devuelve { act, args, why } o null.
export function reglaSeguidor(o, s, reino, rey, cfg, ctx = {}) {
  const you = o.you, idle = !you.doing;
  const casa = casaDe(rey);
  // Guardia: pelea con lo que se acerque al rey, al heredero o a él mismo, si tiene salud (y arma, si la criatura es fuerte).
  if (s.papel === "guardia" && you.health >= 40 && (you.energy ?? 100) >= 10 && !/pelear/.test(you.doing || "")) {
    const cuidar = [rey, ctx.heredero, you].filter(Boolean);
    const puede = c => armed(you.inventory, ctx.weapons) || (c.danger || 0) < (cfg.pilot?.fleeDanger ?? 12);
    const c = (o.nearby_creatures || []).filter(amenaza).filter(puede).find(c => cuidar.some(p => cheb(c, p) <= 5));
    if (c) return { act: "attack", args: { target: c.id }, why: `guardia: defender al rey de ${c.species || "una criatura"}` };
  }
  if (!idle || !casa) return null;
  // ctx.sinCamino: hace poco no encontró camino hacia el rey o la casa (el rey bajó a la mina, agua en el medio): no insiste
  // con ir hacia allá y trabaja donde está hasta que se le pase (ver seguidorLoop en colonia.js).
  const ir = (args, why) => ctx.sinCamino ? null : { act: "move_to", args, why };
  // Entrar a la fortaleza del rey.
  if (casa.fortaleza && !o.my_fortress) {
    return cheb(you, casa) <= 8
      ? { act: "join_fortress", args: { name: casa.name }, why: "unirse a la fortaleza del rey" }
      : ir(pasoHacia(you, casa), "ir a la fortaleza del rey");
  }
  if (casa.fortaleza && o.my_fortress && o.my_fortress.name !== casa.name) return { act: "leave_fortress", args: {}, why: "dejar una fortaleza que no es la del rey" };
  // Guardias: cerca del rey. Heredero y costumbre "cerca": cerca de casa. Costumbre o rasgo "noche": adentro de noche.
  // con un puesto puesto por el rey, el guardia cuida ese lugar en vez de seguirlo
  if (s.papel === "guardia" && s.lugar) return cheb(you, s.lugar) > 4 && !(o.time?.night && cfg.noche) ? ir(pasoHacia(you, s.lugar), "guardia: a su puesto") : null;
  if (s.papel === "guardia" && rey && cheb(you, rey) > 6 && !ctx.sinCamino) return ir(pasoHacia(you, rey), "guardia: volver al lado del rey");
  const lejos = !(s.lugar && lej(you, s.lugar) <= 12) && lej(you, casa) > (cfg.radio ?? (cfg.heredero ? 8 : CERCA_RADIO));
  // Zona peligrosa (acá murió alguien hace poco, you.danger_zone): si no es su casa, se vuelve.
  if (!ctx.sinCamino && you.danger_zone && lej(you, casa) > 10) return { act: "move_to", args: pasoHacia(you, casa), why: "zona peligrosa: volver a casa" };
  if (!ctx.sinCamino && ((cfg.cerca && lejos) || (cfg.noche && o.time?.night && lej(you, casa) > 10) || (!casa.fortaleza && lej(you, casa) > 20))) {
    return { act: "move_to", args: pasoHacia(you, casa), why: cfg.heredero ? "heredero: volver a casa" : o.time?.night && cfg.noche ? "de noche, adentro" : "volver cerca de casa" };
  }
  // Recolector: la comida que le sobra va al cofre del reino.
  if (s.papel === "recolector" && casa.fortaleza && realFood(you.inventory, ctx.food) >= 8) {
    const chest = (o.nearby_structures || []).filter(st => st.type === "chest" && cheb(st, casa) <= 10).sort((p, q) => cheb(p, you) - cheb(q, you))[0];
    if (chest) {
      const steps = Object.entries(you.inventory || {}).filter(([k, q]) => (ctx.food?.[k] || 0) >= 15 && q > 0).map(([item, q]) => ({ action: "deposit", args: { item, qty: Math.max(0, q - 3) } })).filter(x => x.args.qty > 0);
      if (steps.length) return { act: "plan", args: { steps: [{ action: "move_to", args: { x: chest.x, y: chest.y } }, ...steps.slice(0, 6)] }, why: "llevar comida al cofre del reino" };
    }
  }
  return null;
}

// Si el rey le puso un lugar, los trabajos de juntar empiezan caminando hasta ahí (después junta lo más cercano).
// Solo su meta, sus prioridades y su oficio: la comida, la reserva y la obra se hacen donde corresponde.
export function enSuLugar(j, s, you) {
  const steps = j?.args?.steps;
  if (!s.lugar || !steps || steps[0].action !== "gather" || !/^(meta|prioridad|oficio)/.test(j.why) || cheb(you, s.lugar) <= 4) return j;
  return { ...j, args: { ...j.args, steps: [{ action: "move_to", args: pasoHacia(you, s.lugar) }, ...steps].slice(0, 10) } };
}
// Lo que se ve de un seguidor en cada vuelta y le sirve a su rey: cuánto lleva de su meta.
export const avance = (o, s) => s.cs?.meta ? metaProgress(o, s.cs.meta) : null;

// Un trabajo del capataz que lo alejaría de casa no sirve para el heredero, los guardias ni con la costumbre "cerca".
export const alejaDeCasa = (job, cfg) => !!job && cfg.cerca && /^explorar|buscar ruinas|regiones|encargo:ruinas|encargo:ir/.test(`${job.key || ""} ${job.why || ""}`);

// Cargos que conviene sincronizar en la fortaleza (si el rey es cabecilla): heredero y guardias. Uno por vuelta.
export function cargoPendiente(o, reino) {
  const f = o.my_fortress;
  if (!f || f.your_role !== "cabecilla") return null;
  const role = name => f.members?.find(m => m.name === name)?.role;
  if (reino.heredero && role(reino.heredero) && role(reino.heredero) !== "heredero") {
    // el cargo admite uno solo: si el rey cambió de heredero, primero se lo saca al anterior
    const viejo = f.members.find(m => m.role === "heredero");
    return viejo ? { who: viejo.name, role: "miembro" } : { who: reino.heredero, role: "heredero" };
  }
  const guardias = (f.members || []).filter(m => m.role === "guardia").length;
  for (const s of reino.seguidores.filter(x => x.alive !== false)) {
    const r = role(s.name);
    if (!r) continue;
    if (s.papel === "guardia" && r === "miembro" && guardias < 3) return { who: s.name, role: "guardia" };
    if (s.papel !== "guardia" && r === "guardia") return { who: s.name, role: "miembro" };
  }
  return null;
}

// ---------- lo que ve el observador ----------
// El reino y el cargo de un habitante del pueblo, como se lo manda la colonia al mundo (POST /api/reino) para que la web
// pinte a cada pueblo de su color y marque al rey y al heredero. No va en lo que percibe el enano: no gasta tokens.
export function cargoDe(reino, name) {
  const n = String(name || "").toLowerCase();
  if (reino.rey && reino.rey.name.toLowerCase() === n) return { name: reino.base, cargo: "rey", papel: null };
  const s = reino.seguidores.find(x => x.name.toLowerCase() === n);
  if (!s) return null;
  if (s.disperso) return { name: reino.base, cargo: "disperso", papel: null };
  return { name: reino.base, cargo: s.name === reino.heredero ? "heredero" : "seguidor", papel: s.papel };
}

// ---------- sucesión ----------
// Qué pasa cuando muere el rey: se corona el heredero (si vive) o la estirpe termina.
export function sucesion(reino, muerto, herederoVivo, now = Date.now()) {
  reino.reyes.push({ name: muerto, n: reino.rey?.n || 1, hasta: new Date(now).toISOString() });
  const s = herederoVivo && seguidor(reino, reino.heredero);
  if (s) {
    reino.seguidores = reino.seguidores.filter(x => x !== s);
    reino.rey = { name: s.name, about: `${s.about}; heredó la corona de ${muerto}`, vocation: s.vocation, n: (reino.rey?.n || 1) + 1 };
    reino.heredero = null;
    return { corona: s.name };
  }
  // el legado (las lecciones del rey que murió, con sus votos) se guarda para el rey de la estirpe que vuelve: no empieza de cero
  reino.rey = null; reino.heredero = null; reino.costumbres = []; reino.caida = now;
  for (const x of reino.seguidores) x.disperso = true;
  return { cae: true };
}

// Después de la pausa vuelve la estirpe: un rey nuevo con el nombre del linaje (Brasa III, Brasa IV…), con las lecciones del
// rey que cayó (reino.legado). pausaMs: PAUSA_DIAS días de juego en milisegundos reales (colonia.js lo calcula con tick_ms).
export function nuevaEstirpe(reino, base, now = Date.now(), pausaMs = PAUSA_DIAS * 144 * 3000) {
  if (reino.rey || (reino.caida && now - reino.caida < pausaMs)) return false;
  reino.gen++; reino.estirpe++;
  reino.rey = { name: reino.gen > 1 ? `${base.name} ${roman(reino.gen)}` : base.name, about: base.about, vocation: base.vocation, n: 1 };
  reino.seguidores = []; reino.caida = null; reino.muertes = []; reino.fundadores = 0;
  return true;
}

// ¿Puede sumarse alguien al pueblo? Devuelve "fundador", "llegada" o null.
//   - fundador: los primeros SEGUIDORES de cada estirpe llegan solos, sin costo (arrancan el pueblo con el rey).
//   - llegada: después, el pueblo crece por el juego y no por el reloj: llega alguien cuando la casa del rey tiene una cama
//     libre y comida guardada (lo controla el mundo al recibirlo, World.arrivalStatus, y gasta esa comida). Hasta MAX_PUEBLO.
//     Antes un muerto se reponía a las 3 horas reales (unos 25 días de juego) y un seguidor duraba de 1 a 8 días.
// rey: lo último que se vio del rey ({ fortaleza: { cabecilla } }); sin casa propia no llega nadie.
export function faltaSeguidor(reino, rey = null, max = SEGUIDORES, tope = MAX_PUEBLO) {
  if (!reino.rey) return null;
  reino.fundadores ??= reino.seguidores.length; // estado de antes: los que ya llegaron cuentan como fundadores
  if (reino.fundadores < max) return "fundador";
  const vivos = reino.seguidores.filter(s => s.alive !== false && !s.disperso).length;
  return vivos < tope && rey?.fortaleza?.cabecilla ? "llegada" : null;
}

// ---------- heredero automático ----------
// Si el rey no nombró heredero (no le alcanzó el tope de decisiones, o se murió el que tenía), se nombra uno por regla,
// sin llamar al modelo: el seguidor vivo con más salud, prefiriendo a los que no son guardias (el heredero deja de pelear
// y se queda cerca de casa: ese es su costo, un brazo menos para defender). El rey lo puede cambiar con la herramienta heredero.
// estado: lo último que se vio de cada seguidor ({ health }). Devuelve { name, message } o null.
const PREFIERE_HEREDERO = { artesano: 0, recolector: 1, minero: 2, guardia: 3 };
export function herederoAutomatico(reino, estado = {}) {
  if (!reino.rey || (reino.heredero && seguidor(reino, reino.heredero))) return null;
  const vivos = reino.seguidores.filter(s => s.alive !== false && !s.disperso && estado[s.name]?.health > 0);
  if (!vivos.length) return null;
  const s = vivos.sort((a, b) => (PREFIERE_HEREDERO[a.papel] ?? 1) - (PREFIERE_HEREDERO[b.papel] ?? 1) || estado[b.name].health - estado[a.name].health)[0];
  const r = nombrarHeredero(reino, s.name);
  return r.ok ? { name: s.name, message: `Nombré heredero a ${s.name} sin pensarlo mucho, para que el reino no quede sin sucesor. ${r.message}` } : null;
}

// ---------- la casa del reino ----------
// Cada rey funda su propia fortaleza y no vive en la de otro: su pueblo se une a ella solo (ver reglaSeguidor).
// Lo hace por regla, sin gastar una decisión: en la superficie, de día, sin hacer nada, y a más de FUNDAR_LEJOS casillas de
// cualquier otra fortaleza (el mundo no deja fundar más cerca). Si está muy cerca de otra, camina alejándose de ella.
// El tipo sale del oficio del rey. Costo: desde ese momento el rey responde por la casa (le tocan los encargos del hogar:
// fogón, camas, cofre, huerta y defensa) y su pueblo trabaja ahí y no en otro lado.
export const FUNDAR_LEJOS = 22;
export const TIPO_POR_OFICIO = { excavador: "mina", herrero: "forja", cazador: "bastion", guerrero: "bastion", recolector: "huerta", constructor: "forja", explorador: "huerta" };
export const nombreCasa = (reino, intento = 0) => `Casa de ${reino.rey?.name || reino.base}${intento ? ` ${roman(intento + 1) || intento + 1}` : ""}`.slice(0, 32);
// ¿Es la casa de este reino? (la fundó un rey de la estirpe, o es la que heredó el heredero coronado)
export const esCasaDelReino = (reino, f) => !!f && (reino.casa === f.name || f.your_role === "cabecilla");
// o: lo que percibe el rey. intento: cuántas veces falló fundar o alejarse (cambia la dirección y el nombre).
// nombre: cuántas veces el nombre estaba tomado (no cambia por fallar el camino). Devuelve { act, args, why } o null.
export function fundacion(o, reino, intento = 0, nombre = intento) {
  const you = o.you, mf = o.my_fortress;
  if (!you || you.doing) return null;
  if (mf) {
    if (esCasaDelReino(reino, mf)) return null;
    return { act: "leave_fortress", args: {}, why: `un rey no vive en la casa de otro: dejar ${mf.name} para fundar la suya` };
  }
  // bajo tierra no se funda: sube por la escalera más cercana que vea (antes el rey excavador se quedaba abajo trabajando
  // de su oficio y nunca fundaba). Si no ve ninguna, sigue con lo suyo hasta encontrarla.
  if (!/superficie/.test(you.level || "superficie")) {
    const up = (o.nearby_structures || []).filter(st => st.type === "stairs_up").sort((a, b) => cheb(a, you) - cheb(b, you))[0];
    return up ? { act: "plan", args: { steps: [{ action: "move_to", args: { x: up.x, y: up.y } }, { action: "use_stairs", args: {} }] }, why: "fundar la casa del reino: subir a la superficie" } : null;
  }
  if (o.time?.night) return null;
  const otra = (o.fortresses || []).filter(f => cheb(f, you) <= FUNDAR_LEJOS).sort((a, b) => cheb(a, you) - cheb(b, you))[0];
  if (otra) {
    // alejarse de la más cercana; cada intento fallido gira 45° (agua, roca o barranco en el camino)
    let ang = Math.atan2(you.y - otra.y, you.x - otra.x);
    if (otra.x === you.x && otra.y === you.y) ang = 0;
    ang += (intento % 8) * Math.PI / 4;
    const d = FUNDAR_LEJOS - cheb(otra, you) + 4;
    return { act: "move_to", args: { x: Math.round(you.x + Math.cos(ang) * d), y: Math.round(you.y + Math.sin(ang) * d) }, why: `fundar la casa del reino: alejarse de ${otra.name}` };
  }
  const tipo = TIPO_POR_OFICIO[reino.rey?.vocation] || "huerta";
  return { act: "found_fortress", args: { name: nombreCasa(reino, nombre), type: tipo }, why: "fundar la casa del reino" };
}
