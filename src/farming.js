// Cultivos, comida que se pudre y estaciones del año.

export const DAYS_PER_SEASON = 30;
export const SEASONS = [
  { id: "primavera", grow: 1.2, rot: 1, hunger: 1, regrow: true },
  { id: "verano", grow: 1, rot: 1.5, hunger: 1, regrow: true },
  { id: "otoño", grow: 0.8, rot: 1, hunger: 1, regrow: true },
  { id: "invierno", grow: 0, rot: 0.5, hunger: 1.3, regrow: false }, // afuera no crece nada; sin ropa abrigada da más hambre
];

// seed: lo que se siembra. underground: crece en túneles y cavernas (sin luz, también en invierno).
// days: días de juego hasta cosechar con factor 1. yield: lo que da al cosechar.
export const CROPS = {
  berry_bush: { seed: "berry_seed", days: 2, yield: { berries: 5 } },
  tuber: { seed: "tuber_seed", days: 3, yield: { tuber: 4 } },
  flax: { seed: "flax_seed", days: 2, yield: { fiber: 4, flax_seed: 1 } },
  mushroom: { seed: "spores", days: 3, yield: { mushroom: 4, spores: 1 }, underground: true },
};

// Semillas que aparecen a veces al juntar cosas silvestres.
export const WILD_SEEDS = { berries: [["berry_seed", 0.3], ["tuber_seed", 0.12]], fiber: [["flax_seed", 0.3]], stone: [["spores", 0.04]] };

// Parte que se pudre por día. Lo que no está acá no se pudre.
export const ROT_PER_DAY = { berries: 0.2, meat: 0.3, meal: 0.12, stew: 0.12, tuber: 0.05, mushroom: 0.1, milk: 0.25, egg: 0.05, fish: 0.35 };

export function seasonOf(tick, ticksPerDay) {
  const day = Math.floor(tick / ticksPerDay);
  const i = Math.floor(day / DAYS_PER_SEASON) % SEASONS.length;
  const dayOfSeason = day % DAYS_PER_SEASON;
  return { ...SEASONS[i], index: i, day: dayOfSeason + 1, days_left: DAYS_PER_SEASON - dayOfSeason, next: SEASONS[(i + 1) % SEASONS.length].id, year: Math.floor(day / (DAYS_PER_SEASON * SEASONS.length)) + 1 };
}

// Pudre un inventario un día. factor: estación y protección (vasijas, barriles). Redondeo al azar para no perder de a fracciones.
export function rotInventory(inv, factor, rnd = Math.random) {
  const lost = {};
  for (const [item, rate] of Object.entries(ROT_PER_DAY)) {
    const n = inv[item] || 0;
    if (!n) continue;
    const exact = n * rate * factor;
    const k = Math.min(n, Math.floor(exact) + (rnd() < exact % 1 ? 1 : 0));
    if (!k) continue;
    inv[item] = n - k; if (inv[item] <= 0) delete inv[item];
    lost[item] = k;
  }
  return lost;
}
