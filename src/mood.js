// Ánimo de 0 a 100: sube y baja con lo que le pasa a cada habitante (comer bien, dormir en una habitación linda,
// rezar, la muerte de un compañero, un cargo mal atendido). Reglas del mundo, sin llamadas al modelo.

export const MOOD_START = 60;
export const MAX_FEELINGS = 6;
export const GOOD_FOOD = ["stew", "cheese", "meal", "smoked_meat", "salted_meat"];

export function moodWord(m) { return m >= 75 ? "contento" : m >= 45 ? "tranquilo" : m >= 25 ? "desanimado" : m >= 10 ? "angustiado" : "en crisis"; }
// Cuánto rinde trabajando según el ánimo.
export function moodFactor(m = MOOD_START) { return m >= 75 ? 1.1 : m >= 25 ? 1 : m >= 10 ? 0.8 : 0.6; }

// Lo que exige cada cargo para sentirse bien atendido. check(world, fortress, agent) → true si se cumple.
export const DEMANDS = {
  cabecilla: { text: "una cama con habitación de valor 8 o más en el territorio", check: (w, f) => w.bestRoom(f, "bed") >= 8 },
  intendente: { text: "un cofre en el territorio", check: (w, f) => w.bestRoom(f, "chest") >= 0 },
  capataz: { text: "un taller en el territorio", check: (w, f) => w.bestRoom(f, "workshop") >= 0 },
  cronista: { text: "una mesa en el territorio", check: (w, f) => w.bestRoom(f, "table") >= 0 },
  guardia: { text: "una armadura o un casco", check: (w, f, a) => w.hasArmor(a) },
};

// Agrega o renueva un sentimiento (mismo texto = se renueva).
export function feel(a, text, d, until) {
  a.feelings ||= [];
  const old = a.feelings.find(x => x.t === text);
  if (old) { old.d = d; old.until = until; return; }
  a.feelings.push({ t: text, d, until });
  if (a.feelings.length > MAX_FEELINGS) a.feelings.sort((p, q) => Math.abs(q.d) - Math.abs(p.d)).length = MAX_FEELINGS;
}

// Ánimo hacia el que tiende ahora, y las razones (las que más pesan primero).
export function moodTarget(a, tick) {
  const why = (a.feelings || []).filter(x => x.until > tick).map(x => [x.t, x.d]);
  if (a.hunger > 70) why.push(["hambre", -15]);
  if (a.energy < 20) why.push(["cansancio", -10]);
  const wounds = (a.wounds || []).length;
  if (wounds) why.push(["heridas", -Math.min(15, 5 * wounds)]);
  why.sort((p, q) => Math.abs(q[1]) - Math.abs(p[1]));
  return { target: Math.max(0, Math.min(100, 55 + why.reduce((s, [, d]) => s + d, 0))), why };
}
