// Los pisos del mundo están apilados en la misma grilla: el piso de abajo de (x, y) es (x, y + ALTO_PISO).
// Tiene que valer lo mismo que STRIDE en src/world.js (lo mira agents/selftest.js).
export const ALTO_PISO = 288;
export const pisoDe = p => Math.floor(p.y / ALTO_PISO);
// Distancia sin contar el piso: el que está justo debajo de su casa está en su casa.
export const lej = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y % ALTO_PISO - b.y % ALTO_PISO));
