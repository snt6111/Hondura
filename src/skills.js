// Habilidades que se ganan con la práctica: cada trabajo terminado suma experiencia en su habilidad.
// Más nivel = más velocidad (y en las armas, más daño; en el escudo, más bloqueos). Lo que no se usa se oxida despacio.

export const SKILLS = {
  excavacion: { desc: "sacar piedra y mineral, excavar la montaña" },
  tala: { desc: "cortar árboles" },
  recoleccion: { desc: "juntar bayas y agua" },
  carpinteria: { desc: "fabricar sin estación: tablones, hachas, picos, lanzas" },
  herreria: { desc: "fabricar en la forja" },
  cocina: { desc: "cocinar en el fogón" },
  artesania: { desc: "fabricar en el taller y la curtiembre" },
  alfareria: { desc: "trabajar en el horno: carbón, ladrillos, vasijas y vidrio" },
  fundicion: { desc: "alear metales en la fundición: bronce y acero" },
  tejeduria: { desc: "tejer en el telar" },
  construccion: { desc: "construir estructuras" },
  filo: { desc: "pelear con hachas" },
  punta: { desc: "pelear con lanzas" },
  golpe: { desc: "pelear con mazas, martillos, picos o a puño limpio" },
  distancia: { desc: "tirar con honda o ballesta" },
  escudo: { desc: "parar golpes con escudo" },
  medicina: { desc: "tratar heridas" },
  agricultura: { desc: "sembrar y cosechar" },
  exploracion: { desc: "revisar ruinas" },
  arte: { desc: "grabar, tejer tapices, esculpir y componer canciones" },
};

// Niveles y experiencia acumulada que hace falta para cada uno.
export const LEVELS = ["novato", "aprendiz", "competente", "diestro", "experto", "maestro", "gran maestro"];
export const XP_FOR = [0, 10, 30, 70, 140, 260, 450];
export const SPEED_PER_LEVEL = 0.15; // +15 % de velocidad por nivel
export const TEACH_MIN_LEVEL = 3; // hay que ser al menos diestro para enseñar
export const RUST_AFTER_DAYS = 3; // días de juego sin usar una habilidad antes de que empiece a oxidarse
export const RUST_PER_DAY = 0.03; // se pierde el 3 % de la experiencia por día, nunca más de un nivel

// Oficio de nacimiento → habilidades en las que tiene talento (aprende 1,5 veces más rápido).
export const TALENT = {
  excavador: ["excavacion"],
  herrero: ["herreria", "fundicion", "carpinteria", "artesania", "cocina"],
  constructor: ["construccion", "alfareria", "arte"],
  recolector: ["tala", "recoleccion", "tejeduria", "agricultura"],
  cazador: ["filo", "punta", "golpe", "distancia", "escudo"],
  explorador: ["exploracion"],
  curandero: ["medicina", "arte"],
};

const STATION_SKILL = { forge: "herreria", campfire: "cocina", workshop: "artesania", tannery: "artesania", kiln: "alfareria", smelter: "fundicion", loom: "tejeduria" };
const GATHER_SKILL = { coal: "excavacion", silver_ore: "excavacion", rough_gem: "excavacion", mushroom: "recoleccion", salt: "recoleccion", copper_ore: "excavacion", tin_ore: "excavacion", clay: "recoleccion", sand: "recoleccion", fiber: "recoleccion", stone: "excavacion", ore: "excavacion", wood: "tala", berries: "recoleccion", water: "recoleccion" };

// Qué habilidad usa una tarea en curso (o null si ninguna).
export function skillOfTask(t, recipes) {
  if (!t) return null;
  if (t.type === "gather") return GATHER_SKILL[t.resource] || null;
  if (t.type === "craft") return STATION_SKILL[recipes[t.recipe]?.station] || "carpinteria";
  if (t.type === "build" || t.type === "demolish") return "construccion";
  if (t.type === "crear") return "arte";
  if (t.type === "search") return "exploracion";
  if (t.type === "treat") return "medicina";
  if (t.type === "harvest") return "agricultura";
  return null;
}

export function levelOf(xp = 0) {
  let l = 0;
  while (l + 1 < XP_FOR.length && xp >= XP_FOR[l + 1]) l++;
  return l;
}

export function skillLevel(agent, skill) { return levelOf(agent.skills?.[skill]?.xp || 0); }

// Texto corto para la observación: "aprendiz (14/30)".
export function describeSkill(s) {
  const l = levelOf(s.xp);
  const next = XP_FOR[l + 1];
  return next ? `${LEVELS[l]} (${Math.floor(s.xp)}/${next})` : `${LEVELS[l]} (${Math.floor(s.xp)})`;
}

export function skillsView(agent) {
  const out = {};
  const entries = Object.entries(agent.skills || {}).sort((p, q) => q[1].xp - p[1].xp);
  for (const [k, s] of entries) if (s.xp > 0) out[k] = describeSkill(s);
  return out;
}

// La mejor habilidad de alguien, para mostrar en listas: "herreria: maestro".
export function bestSkill(agent) {
  const top = Object.entries(agent.skills || {}).sort((p, q) => q[1].xp - p[1].xp)[0];
  return top && top[1].xp > 0 ? `${top[0]}: ${LEVELS[levelOf(top[1].xp)]}` : null;
}
