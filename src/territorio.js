// Parte del territorio: lo que un cabecilla sabe de toda su casa sin caminarla. Va en my_fortress.territory y solo lo recibe él.
// - Los cuartos en pie y los recursos que quedan, con el lado y la casilla del más cercano al centro: para mandar a cada uno adonde sirve.
// - Las criaturas bravas que tiene a la vista cualquiera de los suyos, con quién las ve. Lo que nadie mira no figura: si el
//   pueblo se queda adentro o faltan guardias, el rey se entera tarde. Ese es su costo.
// Texto corto y con topes: no crece con el tamaño del territorio ni con la cantidad de criaturas.
import { CUARTOS, VETAS } from "./cuartos.js";

export const VIGIA_R = 7;       // hasta dónde ve cada miembro para el parte
export const MAX_AVISOS = 4;
const RECURSOS = { // casilla → [nombre, recurso que da]. Las que dan lo mismo se suman.
  tree: ["árboles", "wood"], fungus_tree: ["árboles", "wood"], rock: ["roca", "stone"], wet_rock: ["roca", "stone"], bush: ["bayas", "berries"], flax: ["lino", "fiber"],
  water: ["agua", "water"], ore: ["hierro", "ore"], copper_ore: ["cobre", "copper_ore"], tin_ore: ["estaño", "tin_ore"], coal_seam: ["carbón", "coal"],
  silver_ore: ["plata", "silver_ore"], gem_vein: ["gemas", "rough_gem"], herb: ["hierbas", "herb"], mushroom_patch: ["hongos", "mushroom"],
};
const LADOS = ["este", "sureste", "sur", "suroeste", "oeste", "noroeste", "norte", "noreste"];
const METAL_MAX = 4; // vetas que se nombran por piso
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
export const ladoDe = (c, p) => cheb(c, p) <= 2 ? "centro" : LADOS[(Math.round(Math.atan2(p.y - c.y, p.x - c.x) / (Math.PI / 4)) + 8) % 8];

export function parteTerritorio(w, f, rey) {
  const r = w.radiusOf(f), hay = {};
  for (let y = f.y - r; y <= f.y + r; y++) for (let x = f.x - r; x <= f.x + r; x++) {
    if (!w.inBounds(x, y) || !w.inTerritory(f, { x, y }) || w.structureAt(x, y)) continue;
    const rec = RECURSOS[w.tile(x, y)];
    if (!rec) continue;
    const h = (hay[rec[1]] ||= { name: rec[0], n: 0, d: Infinity }), d = cheb(f, { x, y });
    h.n++;
    if (d < h.d) Object.assign(h, { d, x, y });
  }
  const resources = Object.entries(hay).map(([k, h]) => `${k} (${h.name}) ${h.n}, ${ladoDe(f, h)} (${h.x},${h.y})`).join("; ") || "nada para juntar: hay que salir del territorio";
  // pisos adonde llega la escalera de la casa: el pie y las vetas que quedan, cada una con la casilla más cercana al centro
  const { stride: STRIDE, alto: H } = w.pisos;
  const below = w.piesDe(f).map(pie => {
    const vetas = {}, c = { x: f.x, y: pie.y - (pie.y % STRIDE) + (f.y % STRIDE) };
    for (let y = Math.max(pie.lvl * STRIDE, c.y - r); y <= Math.min(pie.lvl * STRIDE + H - 1, c.y + r); y++) for (let x = f.x - r; x <= f.x + r; x++) {
      const t = w.inBounds(x, y) && w.tile(x, y);
      if (!VETAS.has(t) || !w.inTerritory(f, { x, y })) continue;
      const v = (vetas[RECURSOS[t][1]] ||= { n: 0, d: Infinity }), d = cheb(c, { x, y });
      v.n++;
      if (d < v.d) Object.assign(v, { d, x, y });
    }
    const hay = Object.entries(vetas).sort((a, b) => b[1].n - a[1].n).slice(0, METAL_MAX).map(([k, v]) => `${k} ${v.n}, ${ladoDe(c, v)} (${v.x},${v.y})`).join("; ");
    return `piso -${pie.lvl}, escalera en (${pie.x},${pie.y}): ${hay || "sin vetas en tu territorio"}`;
  });
  const rooms = {};
  for (const c of w.roomsOf(f)) for (const [k, t] of Object.entries(CUARTOS)) if (t.has.some(h => c.items[h])) rooms[k] = (rooms[k] || 0) + 1;
  const gente = f.members.map(id => w.agents[id]).filter(a => a?.alive && a !== rey);
  const seen = [];
  for (const c of Object.values(w.creatures)) {
    if (!w.visible(c) || c.asleep || cheb(c, rey) <= VIGIA_R) continue; // lo que ve él mismo ya está en nearby_creatures
    const s = w.speciesOf(c);
    if (s.tame || s.traits.at(-1) === "dócil") continue;
    const v = gente.find(a => cheb(a, c) <= VIGIA_R);
    if (v) seen.push({ d: cheb(f, c), t: `${s.title} en (${c.x},${c.y}), al ${ladoDe(f, c)}, peligro ${s.danger}: la ve ${v.name}` });
  }
  seen.sort((a, b) => a.d - b.d);
  return {
    rooms: Object.entries(rooms).map(([k, n]) => `${n} ${k}`).join(", ") || "ninguno cerrado",
    resources,
    ...(below.length && { below }),
    ...(seen.length && { seen: seen.slice(0, MAX_AVISOS).map(s => s.t) }),
  };
}
