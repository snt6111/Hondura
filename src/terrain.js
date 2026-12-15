// Terreno del mundo grande: se arma solo a partir de la semilla y se carga por zonas.
//
// El mapa se divide en zonas de 32×32 casillas. Una zona recién se crea cuando algo la mira o la pisa,
// y siempre sale igual para la misma semilla. Por eso en el disco solo se guardan las zonas que alguien
// cambió (excavó, taló, construyó encima…): el resto se vuelve a armar igual al cargar.
//
// No sabe nada de habitantes ni criaturas: solo casillas.

export const CHUNK = 32;

// ---------- ruido con semilla ----------
function hash(x, y, s) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const smooth = t => t * t * (3 - 2 * t);
function valueNoise(x, y, s) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = smooth(x - x0), fy = smooth(y - y0);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
// suma de tres capas: formas grandes con detalle chico encima. Devuelve más o menos entre 0 y 1.
function fbm(x, y, s) {
  return (valueNoise(x, y, s) * 4 + valueNoise(x * 2.03, y * 2.03, s + 17) * 2 + valueNoise(x * 4.1, y * 4.1, s + 31)) / 7;
}
export { hash as noiseHash };

// ---------- qué hay en cada casilla ----------
// Versión del generador. Si cambia, las zonas que nadie visitó salen distintas en un mundo ya guardado
// (solo se guardan las zonas cambiadas): por eso conviene reiniciar el mapa cuando sube.
export const GEN_VERSION = 2;

// Paisajes de la superficie, al estilo de los mapas por altura × humedad: cada uno trae casillas propias
// y la región que domina le da un efecto a todo lo que se hace ahí (ver terreno.js).
export const BIOMES = ["laguna", "cumbre", "pantano", "vega", "bosque", "pradera", "matorral"];

// Superficie: lagunas, ríos con su vega de tierra negra, pantanos, bosques, praderas, matorrales secos
// de pedregal y montañas con vetas. Bajo tierra: roca con túneles y cavernas, vetas más ricas cuanto
// más hondo (y bajo las montañas), charcos, árboles de hongos, roca húmeda bajo el agua y magma abajo de todo.
export function makeTerrain(seed, depths = 3) {
  const S = (seed | 0) || 1;
  const height = (x, y) => fbm(x / 48, y / 48, S + 1);
  const moist = (x, y) => fbm(x / 32, y / 32, S + 2);
  const riverD = (x, y) => Math.abs(fbm(x / 70, y / 70, S + 3) - 0.5);
  const river = (x, y) => riverD(x, y) < 0.016;
  const oreKind = (x, y, lvl) => {
    const r = fbm(x / 24, y / 24, S + 40 + lvl);
    return r < 0.4 ? "ore" : r < 0.55 ? "copper_ore" : "tin_ore";
  };

  // forma básica de la superficie (sin mirar vecinos)
  function surfaceBase(x, y) {
    const e = height(x, y);
    if (e < 0.3) return "water";
    if (e < 0.6 && river(x, y)) return "water";
    if (e > 0.61) {
      if (valueNoise(x / 4, y / 4, S + 5) > 0.76) return oreKind(x, y, 0);
      if (e > 0.67 && valueNoise(x / 5, y / 5, S + 6) > 0.8) return "coal_seam";
      return "rock";
    }
    return "land";
  }

  // paisaje de un punto según altura y humedad
  function biomeAt(x, y) {
    const b = surfaceBase(x, y);
    if (b === "water") return "laguna";
    if (b !== "land") return "cumbre";
    const e = height(x, y), m = moist(x, y);
    if (e < 0.37 && m > 0.6) return "pantano";
    if ((e < 0.42 && m > 0.5) || (e < 0.58 && riverD(x, y) < 0.04)) return "vega";
    if (m > 0.58) return "bosque";
    if (m < 0.36) return "matorral";
    return "pradera";
  }

  function surface(x, y) {
    const b = surfaceBase(x, y);
    if (b !== "land") return b;
    const e = height(x, y), m = moist(x, y), h = hash(x, y, S + 9), bio = biomeAt(x, y);
    // orillas: arena, y en las zonas secas, salinas; en el pantano la orilla es barro
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (surfaceBase(x + dx, y + dy) === "water") return bio === "pantano" ? "marsh" : m < 0.45 && e < 0.4 && h < 0.75 ? "salt_flat" : "sand";
    }
    if (e > 0.565) return h < 0.15 ? "rock" : h < 0.5 ? "gravel" : "grass"; // pedregal al pie de la montaña
    if (bio === "pantano") return h < 0.7 ? "marsh" : h < 0.8 ? "grass" : h < 0.88 ? "bush" : "tree";
    if (bio === "vega") {
      if (valueNoise(x / 6, y / 6, S + 7) > 0.72) return h < 0.7 ? "flax" : "loam";
      return h < 0.6 ? "loam" : h < 0.66 ? "tree" : h < 0.69 ? "bush" : "grass";
    }
    if (bio === "bosque") return h < 0.55 ? "tree" : h < 0.6 ? "bush" : "grass";
    if (bio === "matorral") return h < 0.3 ? "gravel" : h < 0.37 ? "bush" : h < 0.39 ? "tree" : h < 0.55 ? "dirt" : "grass";
    if (m > 0.47) return h < 0.14 ? "tree" : h < 0.18 ? "bush" : "grass";
    if (valueNoise(x / 6, y / 6, S + 7) > 0.7) return h < 0.7 ? "flax" : "grass";
    return h < 0.012 ? "bush" : h < 0.02 ? "tree" : "grass";
  }

  function underground(x, y, lvl) {
    const c = fbm(x / 18, y / 18, S + 10 * lvl);
    const tunnel = Math.abs(c - 0.5) < 0.03 + 0.006 * lvl;
    const hall = fbm(x / 26, y / 26, S + 10 * lvl + 3) > 0.7;
    const h = hash(x, y, S + 50 + lvl);
    // justo debajo del agua o del pantano, la roca del piso -1 está empapada
    const wet = lvl === 1 && (surfaceBase(x, y) === "water" || biomeAt(x, y) === "pantano");
    if (tunnel || hall) {
      const pool = fbm(x / 9, y / 9, S + 10 * lvl + 5);
      if (pool > 0.72) return "water";
      if (pool > 0.69 || (wet && h < 0.3)) return "puddle";
      if (h < 0.035) return "mushroom_patch";
      if (lvl <= 2 && h < 0.06) return "fungus_tree";
      return "cave";
    }
    if (lvl === 3 && fbm(x / 16, y / 16, S + 77) > 0.72) return "magma";
    const v = valueNoise(x / 4, y / 4, S + 10 * lvl + 7);
    const under = height(x, y) > 0.6 ? 0.06 : 0; // bajo las montañas hay más vetas
    if (v > 0.85 - 0.015 * lvl - under) return oreKind(x, y, lvl);
    if (lvl <= 2 && valueNoise(x / 5, y / 5, S + 10 * lvl + 8) > 0.87) return "coal_seam";
    if (lvl >= 2 && valueNoise(x / 4, y / 4, S + 10 * lvl + 9) > 0.9) return "silver_ore";
    if (lvl === 3 && h < 0.004) return "gem_vein";
    return wet ? "wet_rock" : "rock";
  }

  // Zonas altas: la montaña vista desde arriba. La ladera (k=1) es suelo donde la superficie pasa de 0.64
  // y la cumbre (k=2) donde pasa de 0.70; más adentro de cada una hay roca maciza que se puede cavar
  // (con vetas), y donde la montaña no llega a esa altura hay cielo: no se pisa.
  const LADERA = 0.64, CUMBRE = 0.7, STEP = 0.06;
  function high(x, y, k) {
    const e = height(x, y), floor = k === 1 ? LADERA : CUMBRE;
    if (e <= floor) return "sky";
    const h = hash(x, y, S + 60 + k);
    if (e > floor + STEP) { // adentro de la montaña
      const v = valueNoise(x / 4, y / 4, S + 61 + k);
      if (v > 0.78) return k === 2 && v > 0.9 ? "silver_ore" : oreKind(x, y, 4 + k);
      if (k === 1 && valueNoise(x / 5, y / 5, S + 63) > 0.84) return "coal_seam";
      return "rock";
    }
    if (k === 1) return h < 0.14 ? "tree" : h < 0.52 ? "alpine_grass" : h < 0.58 ? "herb" : h < 0.8 ? "gravel" : "rock";
    return h < 0.45 ? "snow" : h < 0.62 ? "alpine_grass" : h < 0.66 ? "herb" : h < 0.9 ? "gravel" : "rock";
  }

  return {
    tile(x, lx, ly, lvl) { return lvl === 0 ? surface(x, ly) : lvl > depths ? high(x, ly, lvl - depths) : underground(x, ly, lvl); },
    // ¿hay suelo de ladera (k=1) o de cumbre (k=2) en este punto? Ahí suben las sendas.
    highGround(x, y, k) { const e = height(x, y), f = k === 1 ? LADERA : CUMBRE; return e > f && e <= f + STEP; },
    biomeAt,
    height,
    // paisaje que domina cerca de un punto (para ponerle nombre y efecto a las regiones)
    biome(x, y) {
      const count = {};
      let salt = 0, water = 0;
      for (let i = 0; i < 25; i++) {
        const px = x + ((i % 5) - 2) * 6, py = y + (Math.floor(i / 5) - 2) * 6, b = biomeAt(px, py);
        count[b] = (count[b] || 0) + 1;
        if (b === "laguna") water++;
        for (let k = 0; k < 9; k++) if (surface(px + (k % 3) - 1, py + Math.floor(k / 3) - 1) === "salt_flat") salt++;
      }
      if (salt >= 6) return "salinas";
      const top = Object.entries(count).sort((p, q) => q[1] - p[1])[0][0];
      return top === "laguna" && water <= 15 ? "costa" : top;
    },
  };
}

// ---------- la grilla por zonas ----------
// Guarda los pisos uno debajo del otro, como siempre: el piso n empieza en y = n * stride. Los pisos hondos
// van primero (1, 2, 3…) y después los de altura, que en el mundo están arriba de la superficie.
// Entre piso y piso hay roca maciza ("bedrock") que no se guarda en ningún lado.
export class Grid {
  constructor({ seed, w, h, stride, levels, depths, palette, onNew }) {
    Object.assign(this, { seed, w, h, stride, levels });
    this.terrain = makeTerrain(seed, depths ?? levels - 1); // los pisos después de los hondos son de altura
    this.palette = palette;
    this.code = Object.fromEntries(palette.map((t, i) => [t, i]));
    this.chunks = new Map(); // "cx,cy" → Uint8Array con el código de cada casilla
    this.dirty = new Set(); // zonas que cambiaron desde que se crearon: son las que se guardan
    this.populated = new Set(); // zonas que ya recibieron su contenido (cavernas, ruinas, bajadas)
    this.ver = new Map(); // versión de cada zona, para mandarle al observador solo lo nuevo
    this.version = 0;
    this.onNew = onNew; // se llama una sola vez por zona, la primera vez que existe
  }

  get length() { return this.stride * (this.levels - 1) + this.h; }
  inside(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.length) return false;
    return true;
  }
  isGap(y) { return y % this.stride >= this.h; }

  chunk(cx, cy) {
    const k = cx + "," + cy;
    let c = this.chunks.get(k);
    if (c) return c;
    c = new Uint8Array(CHUNK * CHUNK);
    for (let j = 0; j < CHUNK; j++) {
      const y = cy * CHUNK + j, lvl = Math.floor(y / this.stride), ly = y % this.stride;
      for (let i = 0; i < CHUNK; i++) {
        const x = cx * CHUNK + i;
        c[j * CHUNK + i] = this.code[ly >= this.h || x >= this.w ? "bedrock" : this.terrain.tile(x, x, ly, lvl)];
      }
    }
    this.chunks.set(k, c);
    this.ver.set(k, ++this.version);
    if (!this.populated.has(k)) {
      this.populated.add(k);
      if (this.onNew && !this.gapChunk(cy)) this.onNew(cx, cy);
    }
    return c;
  }
  gapChunk(cy) { return (cy * CHUNK) % this.stride >= this.h; }

  get(x, y) {
    if (!this.inside(x, y)) return undefined;
    if (this.isGap(y)) return "bedrock";
    return this.palette[this.chunk(Math.floor(x / CHUNK), Math.floor(y / CHUNK))[(y % CHUNK) * CHUNK + (x % CHUNK)]];
  }

  set(x, y, t) {
    if (!this.inside(x, y) || this.isGap(y)) return;
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), k = cx + "," + cy;
    const c = this.chunk(cx, cy), i = (y % CHUNK) * CHUNK + (x % CHUNK);
    if (this.palette[c[i]] === t) return;
    if (this.code[t] == null) throw new Error(`Casilla desconocida: ${t}`);
    c[i] = this.code[t];
    this.dirty.add(k);
    this.ver.set(k, ++this.version);
  }

  // Zonas que existen y cambiaron después de cierta versión (para el observador), como texto de un carácter por casilla.
  changedSince(v, chOf) {
    const out = {};
    for (const [k, ver] of this.ver) if (ver > v) out[k] = this.text(k, chOf);
    return out;
  }
  text(k, chOf) {
    const c = this.chunks.get(k);
    let s = "";
    for (let i = 0; i < c.length; i++) s += chOf(this.palette[c[i]]);
    return s;
  }

  // Lo que se guarda: la lista de casillas, las zonas cambiadas y qué zonas ya existen.
  toJSON() {
    const chunks = {};
    for (const k of this.dirty) {
      const c = this.chunks.get(k);
      if (c) chunks[k] = Buffer.from(c).toString("base64");
    }
    return { version: 1, gen: GEN_VERSION, palette: this.palette, chunks, populated: [...this.populated] };
  }

  static fromJSON(data, opts) {
    const g = new Grid(opts);
    // un mundo guardado con otro generador: lo que ya existía queda, pero lo nuevo sale del generador de ahora
    g.genChanged = (data.gen || 1) !== GEN_VERSION ? (data.gen || 1) : 0;
    for (const k of data.populated || []) g.populated.add(k);
    for (const [k, b64] of Object.entries(data.chunks || {})) {
      const raw = Buffer.from(b64, "base64");
      const c = new Uint8Array(CHUNK * CHUNK);
      // si la lista de casillas cambió de orden entre versiones, se traduce por nombre
      for (let i = 0; i < c.length; i++) c[i] = g.code[data.palette[raw[i]]] ?? g.code.rock;
      g.chunks.set(k, c);
      g.dirty.add(k);
      g.ver.set(k, ++g.version);
    }
    return g;
  }
}
