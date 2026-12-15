// Para qué sirve cada terreno. El generador (terrain.js) decide qué casilla va dónde; acá están las reglas
// que hacen que esa diferencia le importe a un enano: dónde rinde la huerta, qué agua enferma, qué región
// ayuda a qué trabajo. Todo lo que dice un "para qué" acá tiene que ser cierto en world.js.

// Nombre de cada paisaje en las regiones ("Vegas de Brunda").
export const REGION_NAMES = {
  laguna: "Lagunas", cumbre: "Cumbres", pantano: "Pantanos", vega: "Vegas", bosque: "Bosque",
  pradera: "Praderas", matorral: "Matorrales", salinas: "Salinas", costa: "Costas",
};

// Cuánto rinde una huerta según el suelo que tiene abajo (multiplica lo que crece por día).
export const FERTILITY = { loam: 1.4, grass: 1, dirt: 1, alpine_grass: 0.9, marsh: 0.8, gravel: 0.7, sand: 0.5 };
export const fertility = tile => FERTILITY[tile] ?? 1;
// Un corral rodeado de pasto (5 casillas o más a 2 de distancia) hace que los animales den el doble.
export const PASTURE = ["grass", "alpine_grass", "loam"];
export const PASTURE_MIN = 5;
// Un pozo saca agua limpia si tiene agua cerca, aunque sea un charco, pantano, roca húmeda o nieve.
export const WELL_SOURCES = ["water", "puddle", "marsh", "wet_rock", "snow"];
export const WELL_RANGE = 3;
// El agua de charco o de pantano enferma seguido; hervida en el fogón queda limpia.
export const DIRTY_WATER_FEVER = 0.25;
