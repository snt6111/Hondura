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
// Superficie: llanos, bosques, lagunas, ríos, montañas con vetas y salinas.
// Bajo tierra: roca con túneles naturales y cavernas abiertas, vetas más ricas cuanto más hondo,
// hongos y charcos en el piso de las cuevas. Plata desde el piso -2 y gemas solo en el -3.
export function makeTerrain(seed) {
  const S = (seed | 0) || 1;
  const height = (x, y) => fbm(x / 48, y / 48, S + 1);
  const moist = (x, y) => fbm(x / 32, y / 32, S + 2);
  const river = (x, y) => Math.abs(fbm(x / 70, y / 70, S + 3) - 0.5) < 0.016;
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
      if (valueNoise(x / 4, y / 4, S + 5) > 0.8) return oreKind(x, y, 0);
      if (e > 0.67 && valueNoise(x / 5, y / 5, S + 6) > 0.82) return "coal_seam";
      return "rock";
    }
    return "land";
  }

  function surface(x, y) {
    const b = surfaceBase(x, y);
    if (b !== "land") return b;
    const e = height(x, y), m = moist(x, y), h = hash(x, y, S + 9);
    // orillas: arena, y en las zonas secas, salinas
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (surfaceBase(x + dx, y + dy) === "water") return m < 0.38 && e < 0.36 && h < 0.5 ? "salt_flat" : "sand";
    }
    if (e > 0.565 && h < 0.35) return "rock"; // piedras sueltas al pie de la montaña
    if (m > 0.58) return h < 0.55 ? "tree" : h < 0.6 ? "bush" : "grass";
    if (m > 0.47) return h < 0.14 ? "tree" : h < 0.18 ? "bush" : "grass";
    if (m > 0.36 && valueNoise(x / 6, y / 6, S + 7) > 0.7) return h < 0.7 ? "flax" : "grass";
    return h < 0.012 ? "bush" : h < 0.02 ? "tree" : "grass";
  }

  function underground(x, y, lvl) {
    const c = fbm(x / 18, y / 18, S + 10 * lvl);
    const tunnel = Math.abs(c - 0.5) < 0.03 + 0.006 * lvl;
    const hall = fbm(x / 26, y / 26, S + 10 * lvl + 3) > 0.7;
    const h = hash(x, y, S + 50 + lvl);
    if (tunnel || hall) {
      if (fbm(x / 9, y / 9, S + 10 * lvl + 5) > 0.72) return "water";
      return h < 0.035 ? "mushroom_patch" : "cave";
    }
    const v = valueNoise(x / 4, y / 4, S + 10 * lvl + 7);
    if (v > 0.85 - 0.015 * lvl) return oreKind(x, y, lvl);
    if (lvl <= 2 && valueNoise(x / 5, y / 5, S + 10 * lvl + 8) > 0.87) return "coal_seam";
    if (lvl >= 2 && valueNoise(x / 4, y / 4, S + 10 * lvl + 9) > 0.9) return "silver_ore";
    if (lvl === 3 && h < 0.004) return "gem_vein";
    return "rock";
  }

  return {
    tile(x, lx, ly, lvl) { return lvl === 0 ? surface(x, ly) : underground(x, ly, lvl); },
    // tipo de paisaje dominante cerca de un punto (para ponerle nombre a las regiones)
    biome(x, y) {
      const count = {};
      for (let i = 0; i < 25; i++) {
        const t = surface(x + ((i % 5) - 2) * 6, y + (Math.floor(i / 5) - 2) * 6);
        count[t] = (count[t] || 0) + 1;
      }
      return Object.entries(count).sort((p, q) => q[1] - p[1])[0][0];
    },
  };
}

// ---------- la grilla por zonas ----------
// Guarda los pisos uno debajo del otro, como siempre: el piso n empieza en y = n * stride.
// Entre piso y piso hay roca maciza ("bedrock") que no se guarda en ningún lado.
export class Grid {
  constructor({ seed, w, h, stride, levels, palette, onNew }) {
    Object.assign(this, { seed, w, h, stride, levels });
    this.terrain = makeTerrain(seed);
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
    return { version: 1, palette: this.palette, chunks, populated: [...this.populated] };
  }

  static fromJSON(data, opts) {
    const g = new Grid(opts);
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
