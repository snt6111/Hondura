// Hogar: la fortaleza como casa de la colonia.
//
// - Encargos de colonia: mientras alguien no tenga fortaleza, su encargo es fundarla (el de más estima entre los que
//   andan sueltos) o unirse a la que ya existe. Van antes que los de oficio.
// - Encargos de hogar: una vez adentro, la fortaleza pide lo básico de una casa, en orden: fogón,
//   un cofre común con comida, un dormitorio cerrado, una parcela sembrada, una sala y la muralla. Cada paso cumplido da méritos a todos los
//   miembros y prestigio (honor) a la fortaleza. Lo cumplido queda cumplido aunque después se rompa algo.
// - Ventajas de vivir adentro: se duerme mejor en una cama propia y el heredero de un miembro nace adentro, ya unido.
//
// Todo lo que el enano ve de esto es una línea corta (you.home) y su encargo (you.goal), para que no suba el gasto.

export const HOME_HONOR = 5;        // prestigio que suma a la fortaleza cada paso del hogar
export const FOUND_MERITS = 10;     // méritos por fundar (una vez por habitante)
export const JOIN_MERITS = 5;       // méritos por unirse (una vez por fortaleza)
export const HOME_FOOD = 6;         // comida que tiene que haber en los cofres comunes
export const HOME_BED_ENERGY = 3.2; // energía por tick durmiendo en una cama dentro de la fortaleza propia (afuera, 2,5)
export const HOME_SLEEP_MOOD = 4;   // ánimo extra por dormir en casa

// Pasos del hogar, en orden. need(f) dice cuántos hacen falta; el mundo cuenta cuántos hay (src/world.js, homeStatus).
// obra: el paso se cumple levantando un plano (src/cuartos.js); el capataz trabaja en la obra que marca el mundo.
export const HOME_STEPS = [
  { key: "fogon", text: "Encendé un fogón dentro de la fortaleza (build campfire).", need: () => 1 },
  { key: "cofre", text: `Armá un cofre común dentro de la fortaleza y guardá ${HOME_FOOD} de comida (build chest y deposit).`, need: () => HOME_FOOD },
  { key: "dormitorio", obra: true, text: "Que haya una cama por miembro en cuartos cerrados (obra dormitorio: my_fortress.work dice qué pieza va y dónde).", need: f => Math.max(1, f.members.length) },
  { key: "huerta", text: "Sembrá una parcela dentro de la fortaleza (build plot y plant).", need: () => 1 },
  { key: "sala", obra: true, text: "Levantá una sala cerrada con mesa y altar (obra sala: my_fortress.work).", need: () => 1 },
  { key: "muralla", obra: true, text: "Cerrá la muralla de la fortaleza con sus puertas (obra muralla: my_fortress.work).", need: () => 1 },
];

// El encargo de un rey sin casa propia (empieza como el de fundar: el capataz lo reconoce por "Fundá la fortaleza").
export const FOUND_KING_TEXT = "Fundá la fortaleza de tu pueblo (found_fortress): un rey no vive en la casa de otro. Subí a la superficie, alejate de las otras fortalezas y fundala; tu pueblo se une solo.";
export const NO_HOME = "Sin fortaleza: dormís a la intemperie, tus cofres no están a salvo, tu heredero arranca de cero y no te llegan caravanas ni pueblos vecinos.";
