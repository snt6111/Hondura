// Animales domésticos y bestias únicas: reglas del mundo, sin llamadas al modelo.

// Comida que se le puede dar a un animal de rebaño para domarlo (se gasta una por intento).
export const TAME_FOOD = ["berries", "tuber", "mushroom"];
// Un animal domado se queda en el corral (pen) más cercano a esta distancia; sin corral, sigue a su dueño.
export const PEN_RANGE = 10;
// Animales por corral: con dos de la misma especie nace una cría cada 3 días, hasta este tope.
export const MAX_PEN = 8;
// Fama por matar una bestia única.
export const BEAST_RENOWN = 10;

// Chance de domar en un intento: 40 % de novato, +10 % por nivel de agricultura (hasta 90 %).
export const tameChance = level => Math.min(0.9, 0.4 + 0.1 * level);

// El trofeo de una bestia única lleva su nombre: trofeo_urendith.
export const trophyOf = s => "trofeo_" + s.name.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
