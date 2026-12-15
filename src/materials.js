// Materiales de las criaturas, calidad de lo fabricado y valor de cada cosa.
// Todo es regla del mundo: no suma llamadas al modelo.
import { relicKind, RELIC_VALUE } from "./terreno.js";

// Lo que deja cada cubierta, además de carne y cuero. Por unidad de "tamaño" (diminuta 1 … enorme 5), con un mínimo de 1.
// shell = caparazón, scales = escamas, fur = pelaje, quills = púas.
export const COVER_DROPS = {
  escamas: { scales: 1 },
  pelaje: { fur: 1 },
  caparazon: { shell: 0.6 },
  puas: { quills: 1 },
  musgo: { spores: 0.4 },
  cuero: { hide: 0.5 },
  lana: { wool: 1 },
  plumas: { feathers: 1 },
};
// Los cuerpos con cuernos o colmillos grandes dejan horn.
export const HORNED = ["hunch", "longarm", "crab"];

// Calidad de lo fabricado: sale según la habilidad de quien lo hace.
export const QUALITY = ["común", "bueno", "excelente", "obra maestra"];
export const QUALITY_DMG = [0, 1, 2, 4];   // suma al daño del arma
export const QUALITY_ARMOR = [0, 0, 1, 2]; // suma a armaduras, cascos y escudos

// Probabilidad de cada calidad según el nivel (0 novato … 6 gran maestro). Se tira de la mejor a la peor.
export function rollQuality(level, rnd = Math.random) {
  const r = rnd();
  if (r < Math.max(0, level - 3) * 0.04) return 3;          // obra maestra: desde experto, 4 % por nivel
  if (r < level * 0.06) return 2;                            // excelente
  if (r < 0.15 + level * 0.08) return 1;                     // bueno
  return 0;
}

// Valor de cada cosa, en "piezas". Sirve para la riqueza guardada de una fortaleza (que da prestigio)
// y para lo que piden y pagan los que vienen de afuera. Lo que no está vale 1.
export const VALUE = {
  wood: 1, stone: 1, berries: 1, water: 0, fiber: 1, clay: 1, sand: 1, salt: 3, coal: 2, charcoal: 2,
  ore: 3, copper_ore: 3, tin_ore: 4, silver_ore: 8, rough_gem: 15,
  plank: 2, brick: 2, glass: 4, cloth: 4, leather: 4, hide: 2, bone: 2, horn: 4, fur: 4, scales: 4, shell: 5, quills: 2,
  ingot: 8, bronze: 10, steel: 20, silver: 25, gem: 40, jewel: 90,
  meat: 2, meal: 4, stew: 5, tuber: 2, mushroom: 2, smoked_meat: 4, salted_meat: 5, brew: 5,
  axe: 6, pickaxe: 7, spear: 6, club: 3, sling: 4, bolt: 1, tools_kit: 15, barrel: 18, jar: 3, figurine: 6,
  battle_axe: 20, war_hammer: 28, iron_spear: 20, crossbow: 25, bronze_spear: 25, steel_spear: 45, steel_axe: 45, steel_hammer: 60,
  hide_armor: 10, leather_armor: 18, scale_armor: 26, iron_armor: 40, steel_armor: 90, wood_shield: 8, shell_shield: 16, iron_shield: 30,
  hide_cap: 4, horn_helm: 12, wool: 3, feathers: 1, milk: 2, egg: 2, cheese: 6, iron_helm: 15, warm_clothes: 14, fur_coat: 20, bandage: 2, splint: 2, salve: 3, bone_charm: 8, trophy: 30,
};
export const valueOf = item => VALUE[item] ?? (item.startsWith("trofeo_") ? 150 : relicKind(item) ? RELIC_VALUE : 1); // el trofeo con nombre de una bestia única vale mucho
// Lo fabricado con calidad vale más: bueno ×1,5, excelente ×2, obra maestra ×4.
export const QUALITY_VALUE = [1, 1.5, 2, 4];
