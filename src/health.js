// Temperatura por lugar y enfermedades con contagio. Reglas del mundo, sin llamadas al modelo.

// Temperatura de base de la superficie por estación (de día; de noche, 4 grados menos).
export const SEASON_TEMP = { primavera: 14, verano: 26, "otoño": 12, invierno: 0 };
export const UNDERGROUND_TEMP = 12; // bajo tierra no cambia con la estación (+2 por piso)
export const HEAT = { campfire: 10, forge: 12, kiln: 12, smelter: 15 }; // calor a 3 casillas o menos
export const COLD = 5, HOT = 30;

export function tempWord(t) { return t < COLD ? "frío" : t > HOT ? "calor" : t < 12 ? "fresco" : t > 24 ? "templado y cálido" : "templado"; }

// contagion: chance cada 6 ticks de pasarla a quien esté a 1 casilla. ticks: lo que dura.
export const DISEASES = {
  gripe: { desc: "gripe", ticks: 2 * 144, work: 0.8, energy: 0.1, health: 0, contagion: 0.04, mood: -6 },
  fiebre: { desc: "fiebre del pantano", ticks: 3 * 144, work: 0.7, energy: 0, health: 0.03, contagion: 0, mood: -8 },
  peste: { desc: "peste de los muertos", ticks: 4 * 144, work: 0.6, energy: 0.05, health: 0.05, contagion: 0.03, mood: -10 },
};
export const IMMUNE_TICKS = 10 * 144; // después de curarse, no se vuelve a enfermar de lo mismo por 10 días
// Chances cada 6 ticks: frío sin abrigo → gripe; muerto sin enterrar a 3 casillas → peste. Comer carne cruda o tomar agua de charco → fiebre.
export const CHANCE = { cold: 0.006, corpse: 0.02, rawMeat: 0.05, water: 0.02 };

export const diseaseFactor = a => (a.sick ? DISEASES[a.sick.id].work : 1);
export function sickView(a) {
  if (!a.sick) return undefined;
  const d = DISEASES[a.sick.id];
  return `${d.desc}${d.contagion ? " (contagia a quien esté al lado)" : ""}; se cura en ${Math.max(1, Math.round(a.sick.left / 144 * 10) / 10)} días, el doble de rápido durmiendo en una cama o con treat y salve`;
}
