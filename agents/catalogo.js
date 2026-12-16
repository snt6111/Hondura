// Las estructuras en pocas líneas para la parte fija (cacheada) del prompt de cada enano:
// nombre, costo y para qué sirve. Antes solo iba el costo, y el modelo no sabía, por ejemplo,
// que la puerta deja pasar a los habitantes y frena a las criaturas.
export function structuresBrief(structures) {
  return Object.entries(structures)
    .map(([k, s]) => `${k} (${Object.entries(s.cost || {}).map(([i, n]) => `${i} ${n}`).join(", ") || "gratis"})${s.use ? `: ${s.use}` : ""}${s.serves?.length ? ` [cubre ${s.serves.map(x => x.need).join(", ")}]` : ""}`)
    .join("\n");
}

// Las recetas en una línea cada una, más cortas que el JSON: "nombre: lo que entra → lo que sale @estación".
// Si sale 1 objeto con el mismo nombre de la receta, no se repite. Así entra el para qué de los objetos sin pasar el tope.
const items = o => Object.entries(o || {}).map(([i, n]) => `${i} ${n}`).join(", ");
export function recipesBrief(recipes) {
  return Object.entries(recipes)
    .map(([k, r]) => `${k}: ${items(r.in)}${r.out && !(Object.keys(r.out).length === 1 && r.out[k] === 1) ? ` → ${items(r.out)}` : ""}${r.station ? ` @${r.station}` : ""}`)
    .join("\n");
}

// Para qué sirve cada objeto: la comida con cuánto baja el hambre, las armas con su daño y familia,
// lo que protege con cuánto, y lo demás con su uso (src/objetos.js, en /api/rules como items).
export function itemsBrief(rules) {
  const c = rules.combat || {};
  const weapons = Object.entries(c.weapons || {}).map(([k, w]) => `${k} ${w.dmg} ${w.family}${w.hands === 2 ? " (2 manos)" : ""}${w.ammo ? ` (tira ${w.ammo})` : ""}`);
  return [
    `Comida (cuánto baja el hambre): ${items(rules.food)}`,
    `Armas (daño y familia): ${weapons.join(", ")}`,
    `Armaduras (restan daño): ${items(c.armors)}. Cascos: ${items(c.helmets)}. Escudos (a veces paran el golpe entero): ${Object.keys(c.shields || {}).join(", ")}`,
    ...Object.entries(rules.items || {}).map(([k, u]) => `${k}: ${u}`),
    ...(rules.relics ? [`reliquias (tipo_de_lugar, salen de las ruinas): ${Object.entries(rules.relics).map(([k, u]) => `${k}: ${u}`).join("; ")}`] : []),
  ].filter(Boolean).join("\n");
}
