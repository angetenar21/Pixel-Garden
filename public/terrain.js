/* ═══════════════════════════════════════════════════════════════════════════
   Pixel Garden — Terrain Generator
   Seeded simplex-noise-based procedural terrain (Pokémon top-down style)
   ═══════════════════════════════════════════════════════════════════════════ */

// ── Simplex Noise (self-contained, seeded) ───────────────────────────────
// Based on Stefan Gustavson's simplex noise implementation
class SimplexNoise {
  constructor(seed = 42) {
    this.grad3 = [
      [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
      [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
      [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]
    ];
    this.perm = new Uint8Array(512);
    this._seed(seed);
  }

  _seed(seed) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    // Fisher-Yates shuffle with seeded RNG
    let s = seed;
    for (let i = 255; i > 0; i--) {
      s = (s * 16807 + 0) % 2147483647;
      const j = s % (i + 1);
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  noise2D(x, y) {
    const F2 = 0.5 * (Math.sqrt(3) - 1);
    const G2 = (3 - Math.sqrt(3)) / 6;
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const X0 = i - t, Y0 = j - t;
    const x0 = x - X0, y0 = y - Y0;
    let i1, j1;
    if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    const gi0 = this.perm[ii + this.perm[jj]] % 12;
    const gi1 = this.perm[ii + i1 + this.perm[jj + j1]] % 12;
    const gi2 = this.perm[ii + 1 + this.perm[jj + 1]] % 12;
    let n0 = 0, n1 = 0, n2 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) { t0 *= t0; n0 = t0 * t0 * (this.grad3[gi0][0] * x0 + this.grad3[gi0][1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) { t1 *= t1; n1 = t1 * t1 * (this.grad3[gi1][0] * x1 + this.grad3[gi1][1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) { t2 *= t2; n2 = t2 * t2 * (this.grad3[gi2][0] * x2 + this.grad3[gi2][1] * y2); }
    return 70 * (n0 + n1 + n2);
  }
}

// ── Terrain Types ────────────────────────────────────────────────────────
const TERRAIN = {
  DEEP_WATER:    0,
  SHALLOW_WATER: 1,
  SAND:          2,
  GRASS_LIGHT:   3,
  GRASS_DARK:    4,
  STONE:         5,
  TREES:         6
};

const TERRAIN_INFO = {
  [TERRAIN.DEEP_WATER]:    { name: 'Deep Water',     plantable: false, category: null,    symbol: '🔷' },
  [TERRAIN.SHALLOW_WATER]: { name: 'Shallow Water',  plantable: true,  category: 'water', symbol: '💧' },
  [TERRAIN.SAND]:          { name: 'Sand',            plantable: true,  category: 'land',  symbol: '🏖️' },
  [TERRAIN.GRASS_LIGHT]:   { name: 'Grass',           plantable: true,  category: 'land',  symbol: '🟩' },
  [TERRAIN.GRASS_DARK]:    { name: 'Grass',           plantable: true,  category: 'land',  symbol: '🟩' },
  [TERRAIN.STONE]:         { name: 'Stone Path',      plantable: false, category: null,    symbol: '🪨' },
  [TERRAIN.TREES]:         { name: 'Dense Forest',    plantable: false, category: null,    symbol: '🌳' }
};

// ── Color palettes per terrain ───────────────────────────────────────────
const TERRAIN_COLORS = {
  [TERRAIN.DEEP_WATER]:    { a: '#0e4080', b: '#1558a0' },
  [TERRAIN.SHALLOW_WATER]: { a: '#1a6fb0', b: '#2389da' },
  [TERRAIN.SAND]:          { a: '#c4a858', b: '#d4b878' },
  [TERRAIN.GRASS_LIGHT]:   { a: '#4a8c3f', b: '#56a044' },
  [TERRAIN.GRASS_DARK]:    { a: '#2d6a27', b: '#347a2e' },
  [TERRAIN.STONE]:         { a: '#6a6a5a', b: '#7a7a6a' },
  [TERRAIN.TREES]:         { a: '#1a4a14', b: '#1e3a18' }
};

// ── Terrain Map Generator ────────────────────────────────────────────────
const SEED = 12345;
const GRID_SIZE = 100;

let terrainMap = null; // Lazy-init

function generateTerrain() {
  if (terrainMap) return terrainMap;

  const noise = new SimplexNoise(SEED);
  const noise2 = new SimplexNoise(SEED + 77);   // moisture layer
  const noise3 = new SimplexNoise(SEED + 333);  // detail layer

  terrainMap = new Uint8Array(GRID_SIZE * GRID_SIZE);

  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const nx = x / GRID_SIZE;
      const ny = y / GRID_SIZE;

      // Multi-octave elevation
      let elevation =
        0.6 * noise.noise2D(nx * 4, ny * 4) +
        0.3 * noise.noise2D(nx * 8, ny * 8) +
        0.1 * noise.noise2D(nx * 16, ny * 16);

      // Moisture for variety
      let moisture =
        0.7 * noise2.noise2D(nx * 3, ny * 3) +
        0.3 * noise2.noise2D(nx * 7, ny * 7);

      // Detail for trees/stones
      let detail = noise3.noise2D(nx * 12, ny * 12);

      // Classify terrain
      let terrain;
      if (elevation < -0.25) {
        terrain = TERRAIN.DEEP_WATER;
      } else if (elevation < -0.1) {
        terrain = TERRAIN.SHALLOW_WATER;
      } else if (elevation < 0.0) {
        terrain = TERRAIN.SAND;
      } else if (elevation < 0.45) {
        // Grassland — use moisture for variety
        if (detail > 0.55 && elevation > 0.15) {
          terrain = TERRAIN.TREES;
        } else if (detail < -0.6 && elevation > 0.1) {
          terrain = TERRAIN.STONE;
        } else {
          terrain = moisture > 0 ? TERRAIN.GRASS_LIGHT : TERRAIN.GRASS_DARK;
        }
      } else {
        // High elevation = stone/mountain
        terrain = detail > 0.2 ? TERRAIN.TREES : TERRAIN.STONE;
      }

      terrainMap[y * GRID_SIZE + x] = terrain;
    }
  }

  // Post-process: add sand borders around water
  const copy = new Uint8Array(terrainMap);
  for (let y = 1; y < GRID_SIZE - 1; y++) {
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const idx = y * GRID_SIZE + x;
      const t = copy[idx];
      if (t === TERRAIN.GRASS_LIGHT || t === TERRAIN.GRASS_DARK) {
        // Check if adjacent to water
        const neighbors = [
          copy[(y - 1) * GRID_SIZE + x],
          copy[(y + 1) * GRID_SIZE + x],
          copy[y * GRID_SIZE + (x - 1)],
          copy[y * GRID_SIZE + (x + 1)]
        ];
        if (neighbors.some(n => n === TERRAIN.DEEP_WATER || n === TERRAIN.SHALLOW_WATER)) {
          terrainMap[idx] = TERRAIN.SAND;
        }
      }
    }
  }

  return terrainMap;
}

function getTerrainAt(x, y) {
  if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) return TERRAIN.DEEP_WATER;
  const map = generateTerrain();
  return map[y * GRID_SIZE + x];
}

function getTerrainInfo(terrainType) {
  return TERRAIN_INFO[terrainType] || TERRAIN_INFO[TERRAIN.DEEP_WATER];
}

function getTerrainColor(terrainType, x, y) {
  const colors = TERRAIN_COLORS[terrainType];
  if (!colors) return '#000';
  return ((x + y) % 2 === 0) ? colors.a : colors.b;
}

// Export for use in app.js (via global)
window.TerrainSystem = {
  TERRAIN,
  TERRAIN_INFO,
  TERRAIN_COLORS,
  GRID_SIZE,
  generateTerrain,
  getTerrainAt,
  getTerrainInfo,
  getTerrainColor
};
