// Pueblos vecinos que funcionan por reglas (sin llamadas al modelo): cada estación mandan una caravana
// a cada fortaleza con la que se llevan bien, y los belicosos piden tributo o atacan a las que les caen mal o son ricas.
import { valueOf } from "./materials.js";

const NA = ["Bar", "Dul", "Kaz", "Mor", "Thal", "Grim", "Ost", "Vel", "Zan", "Ruk"];
const NB = ["adûn", "ekar", "umbra", "ondal", "ezur", "aloth", "imir", "aska"];
export const CIV_KINDS = [
  { id: "colina", desc: "enanos de la colina, mineros y tozudos", sells: { tin_ore: 6, copper_ore: 4, coal: 6 }, buys: ["meal", "cloth", "plank", "brew"], warlike: 0 },
  { id: "llano", desc: "mercaderes del llano, viven del trueque", sells: { salt: 6, rough_gem: 2, cloth: 4, berry_seed: 3 }, buys: ["ingot", "bronze", "steel", "figurine", "jewel"], warlike: 0 },
  { id: "pantano", desc: "clanes del pantano, desconfiados y pendencieros", sells: { hide: 4, fur: 3, salt: 3 }, buys: ["bronze_spear", "spear", "axe", "meat", "smoked_meat"], warlike: 1 },
];
export const CARAVAN_DAYS = 3;      // días que se queda una caravana
export const TRIBUTE_DAYS = 6;      // días para pagar un tributo antes del ataque
export const MARKUP = 1.25;         // lo que piden de más por lo que venden (con buena relación, menos)
export const TRADE_GOOD = 2;        // relación que se gana por cada trueque con su caravana
export const RAIDERS = 3;           // guerreros por ataque

export function makeCivs(rnd) {
  return CIV_KINDS.map((k, i) => ({ id: k.id, name: NA[Math.floor(rnd() * NA.length)] + NB[(i * 3 + Math.floor(rnd() * 3)) % NB.length], kind: k.id }));
}
export const kindOf = civ => CIV_KINDS.find(k => k.id === civ.kind);

// Relación de 0 a 100 en palabras.
export function relationWord(r) { return r >= 70 ? "amigos" : r >= 45 ? "cordiales" : r >= 25 ? "tensos" : "hostiles"; }

// Lo que vale un lote para una caravana.
export const lotValue = items => Object.entries(items).reduce((s, [k, n]) => s + valueOf(k) * n, 0);
// Cuánto hay que dar por un lote que venden: más caro si la relación es mala (de ×1,5 a ×1).
export const priceFactor = rel => MARKUP + 0.25 - Math.min(0.5, rel / 200);
// Lo que pagan por lo que les gusta: al valor; lo demás, a la mitad.
export const buyValue = (civ, items) => Object.entries(items).reduce((s, [k, n]) => s + valueOf(k) * n * (kindOf(civ).buys.includes(k) ? 1 : 0.5), 0);

// Tributo que pide un pueblo belicoso: una parte de la riqueza guardada, al menos 20.
export const tributeOf = wealth => Math.max(20, Math.round(wealth * 0.1));

// Los guerreros que manda un pueblo cuando no le pagan el tributo (una "especie" más, de hábitat "pueblo").
export function warriorSpecies(civ) {
  return {
    name: civ.name, habitat: "pueblo", civ: civ.id, title: `Guerrero de ${civ.name}`,
    description: `Guerrero de ${civ.name} (${kindOf(civ).desc}) con lanza y escudo de cuero. Viene a cobrar.`,
    traits: ["humanoide", "mediana", "pack", "furiosa"], hp: 30, atk: 5, def: 2, speed: 1, sense: 8,
    regen: 0, venom: 0, thorns: 0, aggro: 2, flees: false, pack: true, eatsWood: false, bash: true,
    cover: "cuero", loot: { spear: 1, hide: 1 }, danger: 12,
  };
}
