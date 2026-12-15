// IA del mundo (gasto bajo): pedidos que el mundo deja para un narrador externo (agents/mundo.js), que los contesta
// con el modelo dentro de su propio tope diario. Si no hay narrador, o no contesta a tiempo, el mundo usa sus reglas.
// Lo que el modelo devuelve se limpia y se recorta, y solo puede elegir entre opciones fijas: nunca ejecuta nada libre.

export const AI_WAIT_TICKS = 144;      // si nadie contesta en un día de juego, se usa la regla
export const MAX_QUEUE = 20;           // pedidos esperando como máximo (los más viejos se resuelven por regla)
export const CHRONICLE_EVERY_MS = 24 * 3600e3;    // una entrada de la crónica del mundo por día real
export const SUMMARY_EVERY_MS = 7 * 24 * 3600e3;  // y un resumen por semana real
export const MAX_WORLD_CHRONICLE = 60, MAX_MASTERWORKS = 40;
export const LIMITS = { entry: 700, summary: 1500, name: 60, desc: 240 };

// Texto seguro para mostrar: sin caracteres de control, sin enlaces ni etiquetas, con largo máximo.
export function clean(s, max) {
  return String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\bhttps?:\/\/\S+/gi, "").replace(/www\.\S+/gi, "").replace(/[<>`]/g, "")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

// Lo que el narrador tiene que devolver para cada tipo de pedido (para la herramienta "responder" del modelo).
export const ANSWER_SCHEMAS = {
  cronica: { type: "object", properties: { text: { type: "string", description: "La entrada del día, 3 a 6 oraciones" } }, required: ["text"] },
  resumen: { type: "object", properties: { text: { type: "string", description: "El resumen de la semana, uno o dos párrafos" } }, required: ["text"] },
  obra: { type: "object", properties: { name: { type: "string", description: "Nombre propio de la obra, 2 a 5 palabras" }, desc: { type: "string", description: "Una o dos oraciones: cómo es y qué la hace única" } }, required: ["name", "desc"] },
};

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
  return { error: "Tipo de pedido desconocido." };
}

// Nombre por regla para una obra maestra, cuando no hay narrador.
const MW_A = ["La Furia", "El Orgullo", "La Promesa", "El Silencio", "La Luz", "El Eco", "La Memoria", "El Juramento"];
export function ruleMasterworkName(rnd, maker) {
  return `${MW_A[Math.floor(rnd() * MW_A.length)]} de ${maker}`;
}
