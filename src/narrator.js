// IA del mundo (gasto bajo): pedidos que el mundo deja para un narrador externo (agents/mundo.js), que los contesta
// con el modelo dentro de su propio tope diario. Si no hay narrador, o no contesta a tiempo, el mundo usa sus reglas.
// Lo que el modelo devuelve se limpia y se recorta, y solo puede elegir entre opciones fijas: nunca ejecuta nada libre.

export const AI_WAIT_TICKS = 144;      // si nadie contesta en un día de juego, se usa la regla
export const MAX_QUEUE = 20;           // pedidos esperando como máximo (los más viejos se resuelven por regla)
export const CHRONICLE_EVERY_MS = 24 * 3600e3;    // una entrada de la crónica del mundo por día real
export const SUMMARY_EVERY_MS = 7 * 24 * 3600e3;  // y un resumen por semana real
export const MAX_WORLD_CHRONICLE = 60, MAX_MASTERWORKS = 40;
export const LIMITS = { entry: 700, summary: 1500, name: 60, desc: 240, message: 220, says: 160 };
export const LEADER_EVERY_MS = 24 * 3600e3;     // cada líder de pueblo decide una vez por día real
export const ENVOY_COOLDOWN_DAYS = 3;           // un enviado por fortaleza cada 3 días de juego
export const CRISIS_TICKS = 36;                 // lo que dura una crisis que deja sin trabajar

// Opciones cerradas entre las que eligen los líderes de los pueblos, los enviados y los enanos en crisis.
export const LEADER_ACTIONS = ["nada", "regalo", "caravana", "pedir_tributo", "amenazar"];
export const ENVOY_OUTCOMES = ["paz", "trato", "rechazo", "ofensa"];
export const CRISIS_REACTIONS = ["se_encierra", "llora", "rabieta", "se_emborracha", "vaga", "pide_ayuda"];

// Texto seguro para mostrar: sin caracteres de control, sin enlaces ni etiquetas, con largo máximo.
export function clean(s, max) {
  return String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\bhttps?:\/\/\S+/gi, "").replace(/www\.\S+/gi, "").replace(/[<>`]/g, "")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

// Valida una respuesta: devuelve el valor limpio o un texto de error.
export function checkAnswer(kind, a) {
  if (!a || typeof a !== "object") return { error: "Falta la respuesta." };
  if (kind === "cronica" || kind === "resumen") {
    const text = clean(a.text, kind === "cronica" ? LIMITS.entry : LIMITS.summary);
    return text.length >= 20 ? { text } : { error: "Texto demasiado corto." };
  }
  if (kind === "obra") {
    const name = clean(a.name, LIMITS.name).replace(/^[«"']+|[»"']+$/g, ""), desc = clean(a.desc, LIMITS.desc);
    return name.length >= 3 ? { name, desc } : { error: "Falta el nombre." };
  }
  if (kind === "lider") {
    if (!LEADER_ACTIONS.includes(a.action)) return { error: `action tiene que ser una de: ${LEADER_ACTIONS.join(", ")}` };
    return { fortress: clean(a.fortress, 60), action: a.action, message: clean(a.message, LIMITS.message) };
  }
  if (kind === "embajada") {
    if (!ENVOY_OUTCOMES.includes(a.outcome)) return { error: `outcome tiene que ser uno de: ${ENVOY_OUTCOMES.join(", ")}` };
    return { outcome: a.outcome, reply: clean(a.reply, LIMITS.message) };
  }
  if (kind === "crisis") {
    if (!CRISIS_REACTIONS.includes(a.reaction)) return { error: `reaction tiene que ser una de: ${CRISIS_REACTIONS.join(", ")}` };
    return { reaction: a.reaction, says: clean(a.says, LIMITS.says) };
  }
  return { error: "Tipo de pedido desconocido." };
}

// Nombre por regla para una obra maestra, cuando no hay narrador.
const MW_A = ["La Furia", "El Orgullo", "La Promesa", "El Silencio", "La Luz", "El Eco", "La Memoria", "El Juramento"];
export function ruleMasterworkName(rnd, maker) {
  return `${MW_A[Math.floor(rnd() * MW_A.length)]} de ${maker}`;
}
