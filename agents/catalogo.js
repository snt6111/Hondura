// Las estructuras en pocas líneas para la parte fija (cacheada) del prompt de cada enano:
// nombre, costo y para qué sirve. Antes solo iba el costo, y el modelo no sabía, por ejemplo,
// que la puerta deja pasar a los habitantes y frena a las criaturas.
export function structuresBrief(structures) {
  return Object.entries(structures)
    .map(([k, s]) => `${k} (${Object.entries(s.cost || {}).map(([i, n]) => `${i} ${n}`).join(", ") || "gratis"})${s.use ? `: ${s.use}` : ""}`)
    .join("\n");
}
